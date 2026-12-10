import 'dart:io';

import 'package:sqflite/sqflite.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:uuid/uuid.dart';

class SurveyDatabase {
  static final SurveyDatabase instance = SurveyDatabase._();

  SurveyDatabase._();

  late final Future<Database> _database = _openDatabase();

  Future<Database> _openDatabase() async {
    final folder = await getDatabasesPath();

    return openDatabase(
      p.join(folder, 'gridx_surveys.db'),
      version: 1,
      onConfigure: (db) async {
        await db.execute('PRAGMA foreign_keys = ON');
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
            sync_status TEXT NOT NULL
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

  Future<void> saveSurvey({
    required Map<String, Object?> survey,
    required List<String> photoPaths,
  }) async {
    final db = await _database;
    final surveyId = const Uuid().v4();
    final documents = await getApplicationDocumentsDirectory();

    final directory = Directory(
      p.join(documents.path, 'photos', surveyId),
    );

    final status = survey['location_source'] == 'device_gps'
        ? 'PENDING'
        : 'DEMO';

    final photoRecords = <Map<String, Object?>>[];

    try {
      await directory.create(recursive: true);

      for (final source in photoPaths) {
        final photoId = const Uuid().v4();

        final destination = p.join(
          directory.path,
          '$photoId${p.extension(source)}',
        );

        final savedFile = await File(source).copy(destination);

        photoRecords.add({
          'id': photoId,
          'survey_id': surveyId,
          'file_path': savedFile.path,
          'sync_status': status,
        });
      }

      await db.transaction((txn) async {
        await txn.insert('surveys', {
          ...survey,
          'id': surveyId,
          'created_at': DateTime.now().toUtc().toIso8601String(),
          'sync_status': status,
        });

        for (final photo in photoRecords) {
          await txn.insert('photos', photo);
        }
      });
    } catch (_) {
      if (await directory.exists()) {
        await directory.delete(recursive: true);
      }
      rethrow;
    }
  }

  Future<List<Map<String, Object?>>> getSurveys() async {
    final db = await _database;

    return db.query(
      'surveys',
      orderBy: 'created_at DESC',
    );
  }

  Future<List<Map<String, Object?>>> getPhotos(
      String surveyId,
      ) async {
    final db = await _database;

    return db.query(
      'photos',
      where: 'survey_id = ?',
      whereArgs: [surveyId],
    );
  }
}
