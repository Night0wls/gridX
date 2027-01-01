import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:sqflite/sqflite.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:uuid/uuid.dart';

import '../models/survey_record.dart';

class SurveyDatabase {
  // The original, unassigned database stays available in debug test mode.
  static SurveyDatabase _active = SurveyDatabase._('');
  static SurveyDatabase get instance => _active;

  static void useAccount(String server, String userId) {
    // A deterministic namespace separates users and backend environments.
    final scope = const Uuid().v5(
      '6ba7b811-9dad-11d1-80b4-00c04fd430c8',
      '$server/users/$userId',
    );
    if (_active._scope != scope) _active = SurveyDatabase._(scope);
  }

  final String _scope;
  SurveyDatabase._(this._scope);

  String get _databaseName => _scope.isEmpty
      ? 'gridx_surveys.db'
      : 'gridx_surveys_$_scope.db';

  Future<Directory> _photoDirectory(String id) async {
    final root = (await getApplicationDocumentsDirectory()).path;
    return Directory(_scope.isEmpty
        ? p.join(root, 'photos', id)
        : p.join(root, 'photos', _scope, id));
  }

  late final Future<Database> _database = _openDatabase();

  // Keep the structured API properties separate from observations and photos.
  static Map<String, Object?> propertiesOf(Map<String, Object?> row) {
    final raw = row['properties_json'];
    if (raw is! String || raw.isEmpty) return const {};
    final decoded = jsonDecode(raw);
    return Map<String, Object?>.from(decoded as Map);
  }

  Future<Database> _openDatabase() async {
    final folder = await getDatabasesPath();

    return openDatabase(
      p.join(folder, _databaseName),
      version: 2,
      onConfigure: (db) async {
        await db.execute('PRAGMA foreign_keys = ON');
      },
      onUpgrade: (db, oldVersion, newVersion) async {
        if (oldVersion < 2) {
          await db.execute('ALTER TABLE surveys ADD COLUMN properties_json TEXT');
          await db.execute('ALTER TABLE surveys ADD COLUMN captured_at TEXT');
          // Version 1 stored only the original UTC save time.
          await db.execute('UPDATE surveys SET captured_at = created_at');
        }
      },
      onCreate: (db, version) async {
        await db.execute('''
          CREATE TABLE surveys (
            id TEXT PRIMARY KEY,
            asset_id TEXT NOT NULL,
            asset_type TEXT NOT NULL,
            asset_detail TEXT,
            condition TEXT NOT NULL,
            latitude REAL NOT NULL,
            longitude REAL NOT NULL,
            accuracy REAL NOT NULL,
            location_source TEXT NOT NULL,
            notes TEXT,
            created_at TEXT NOT NULL,
            sync_status TEXT NOT NULL,
            properties_json TEXT,
            captured_at TEXT
          )
        ''');

        await db.execute('''
          CREATE TABLE photos (
            id TEXT PRIMARY KEY,
            survey_id TEXT NOT NULL,
            file_path TEXT NOT NULL,
            sync_status TEXT NOT NULL,
            FOREIGN KEY (survey_id)
              REFERENCES surveys(id)
              ON DELETE CASCADE
          )
        ''');
      },
    );
  }

  Future<Map<String, Object?>> saveSurvey({
    required Map<String, Object?> survey,
    required List<String> photoPaths,
    Map<String, Object?>? original,
    List<String> originalPhotoPaths = const [],
  }) async {
    if (photoPaths.isEmpty) throw ArgumentError('An asset photo is required.');
    final db = await _database;
    final originalId = original?['id'] as String?;
    // Assign a new client_id when editing any already-uploaded survey so the
    // backend re-processes the edit instead of returning the cached result.
    final originalStatus = original?['sync_status'];
    final replaceClientId = original != null &&
        (originalStatus == 'REJECTED' ||
            originalStatus == 'SYNCED' ||
            originalStatus == 'CONFLICT');
    final id = (originalId == null || replaceClientId)
        ? const Uuid().v4()
        : originalId;
    final directory = await _photoDirectory(originalId ?? id);
    // Keep mock_gps and simulated_* records on the phone as DEMO.
    final status = isDemoOnlyLocationSource(survey['location_source'])
        ? 'DEMO'
        : 'PENDING';
    final createdAt =
        original?['created_at'] ?? DateTime.now().toUtc().toIso8601String();
    final record = <String, Object?>{
      'asset_detail': null,
      'notes': null,
      'properties_json': original?['properties_json'],
      'captured_at': original?['captured_at'] ?? createdAt,
      ...survey,
      'id': id,
      'created_at': createdAt,
      'sync_status': status,
    };
    final added = <Map<String, Object?>>[];
    final retained = originalPhotoPaths.toSet().intersection(
      photoPaths.toSet(),
    );
    final removed = originalPhotoPaths.where(
      (path) => !retained.contains(path),
    );

    try {
      await directory.create(recursive: true);
      for (final source in photoPaths) {
        if (retained.contains(source)) continue;
        final photoId = const Uuid().v4();
        final destination = p.join(
          directory.path,
          '$photoId${p.extension(source)}',
        );
        added.add({
          'id': photoId,
          'survey_id': id,
          'file_path': destination,
          'sync_status': status,
        });
        await File(source).copy(destination);
      }

      await db.transaction((txn) async {
        if (original == null) {
          await txn.insert('surveys', record);
        } else {
          await _checkOriginal(txn, original);
          final current = await _photoPaths(txn, originalId!);
          if (!setEquals(current.toSet(), originalPhotoPaths.toSet())) {
            throw const SurveyChanged();
          }
          if (replaceClientId) {
            await txn.insert('surveys', record);
            for (final path in retained) {
              await txn.update(
                'photos',
                {'survey_id': id, 'sync_status': status},
                where: 'survey_id = ? AND file_path = ?',
                whereArgs: [originalId, path],
              );
            }
            // CASCADE removes any unretained photos linked to originalId.
            await txn.delete(
              'surveys',
              where: 'id = ?',
              whereArgs: [originalId],
            );
          } else {
            await txn.update('surveys', record, where: 'id = ?', whereArgs: [id]);
            for (final path in removed) {
              await txn.delete(
                'photos',
                where: 'survey_id = ? AND file_path = ?',
                whereArgs: [id, path],
              );
            }
            await txn.update(
              'photos',
              {'sync_status': status},
              where: 'survey_id = ?',
              whereArgs: [id],
            );
          }
        }
        for (final photo in added) {
          await txn.insert('photos', photo);
        }
      });
    } catch (_) {
      await _removeCopies(
        directory,
        added.map((row) => row['file_path'] as String),
      );
      rethrow;
    }
    // Keep old photos available until the replacement has committed.
    await _removeCopies(directory, removed);
    return record;
  }

  Future<void> deleteSurvey(Map<String, Object?> original) async {
    final db = await _database;
    final id = original['id'] as String;
    final directory = await _photoDirectory(id);
    final paths = await db.transaction((txn) async {
      await _checkOriginal(txn, original);
      final paths = await _photoPaths(txn, id);
      // The foreign key removes the corresponding photo rows.
      await txn.delete('surveys', where: 'id = ?', whereArgs: [id]);
      return paths;
    });
    await _removeCopies(directory, paths);
  }

  Future<void> _checkOriginal(
    Transaction txn,
    Map<String, Object?> original,
  ) async {
    final rows = await txn.query(
      'surveys',
      where: 'id = ?',
      whereArgs: [original['id']],
    );
    if (rows.isEmpty || !mapEquals(rows.single, original)) {
      throw const SurveyChanged();
    }
  }

  Future<List<String>> _photoPaths(Transaction txn, String id) async {
    final rows = await txn.query(
      'photos',
      columns: ['file_path'],
      where: 'survey_id = ?',
      whereArgs: [id],
    );
    return rows.map((row) => row['file_path'] as String).toList();
  }

  Future<void> _removeCopies(
    Directory directory,
    Iterable<String> paths,
  ) async {
    for (final path in paths) {
      if (!p.equals(p.dirname(path), directory.path)) continue;
      try {
        final file = File(path);
        if (await file.exists()) await file.delete();
      } on FileSystemException catch (error) {
        debugPrint('Unable to remove a local survey photo: ${error.message}');
      }
    }
    try {
      if (await directory.exists() && await directory.list().isEmpty) {
        await directory.delete();
      }
    } on FileSystemException catch (error) {
      debugPrint('Unable to clear the survey folder: ${error.message}');
    }
  }

  Future<int> markConfirmed(
    List<Map<String, Object?>> sent,
    Set<String> confirmed,
  ) async {
    final db = await _database;
    return db.transaction((txn) async {
      var count = 0;
      for (final row in sent) {
        if (row['sync_status'] != 'PENDING' ||
            !confirmed.contains(row['id'])) {
          continue;
        }
        try {
          await _checkOriginal(txn, row);
        } on SurveyChanged {
          continue; // Edited or deleted during the request.
        }
        count += await txn.update(
          'surveys',
          {'sync_status': 'SYNCED'},
          where: 'id = ?',
          whereArgs: [row['id']],
        );
      }
      return count;
    });
  }

  /// Applies API §10.1 per-record sync statuses (`SYNCED`, `CONFLICT`, `REJECTED`).
  Future<int> applySyncResults(
    List<Map<String, Object?>> sent,
    Map<String, String> statusByClientId,
  ) async {
    final db = await _database;
    return db.transaction((txn) async {
      var count = 0;
      for (final row in sent) {
        final nextStatus = statusByClientId[row['id']];
        if (nextStatus == null || row['sync_status'] != 'PENDING') {
          continue;
        }
        try {
          await _checkOriginal(txn, row);
        } on SurveyChanged {
          continue; // Edited or deleted during the request.
        }
        count += await txn.update(
          'surveys',
          {'sync_status': nextStatus},
          where: 'id = ?',
          whereArgs: [row['id']],
        );
      }
      return count;
    });
  }

  Future<List<Map<String, Object?>>> getSurveys() async {
    final db = await _database;

    return db.query('surveys', orderBy: 'created_at DESC');
  }

  Future<List<Map<String, Object?>>> getPhotos(String surveyId) async {
    final db = await _database;

    return db.query('photos', where: 'survey_id = ?', whereArgs: [surveyId]);
  }
}

class SurveyChanged implements Exception {
  const SurveyChanged();
}