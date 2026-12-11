import 'package:material_ui/material_ui.dart';

import '../database/survey_database.dart';
import '../theme/app_theme.dart';
import 'asset_details_screen.dart';

class SyncQueueScreen extends StatefulWidget {
  final bool showAll;

  const SyncQueueScreen({
    super.key,
    this.showAll = false,
  });

  @override
  State<SyncQueueScreen> createState() =>
      _SyncQueueScreenState();
}

class _SyncQueueScreenState
    extends State<SyncQueueScreen> {

  late Future<List<Map<String, Object?>>> _surveys;

  late String _selectedFilter;

  @override
  void initState() {
    super.initState();

    _selectedFilter =
    widget.showAll ? 'All' : 'Pending';

    _surveys =
        SurveyDatabase.instance.getSurveys();
  }

  Future<void> _refresh() async {
    final future =
    SurveyDatabase.instance.getSurveys();

    setState(() {
      _surveys = future;
    });

    try {
      await future;
    } catch (_) {
      // FutureBuilder displays the database error.
    }
  }

  String _typeName(Object? type) {
    switch (type) {
      case 'pole':
        return 'Spun Concrete Pole';
      case 'transformer':
        return 'Transformer';
      case 'meter':
        return 'Meter';
      default:
        return 'Unknown asset';
    }
  }

  IconData _assetIcon(Object? type) {
    switch (type) {
      case 'pole':
        return Icons.electrical_services;
      case 'transformer':
        return Icons.bolt;
      case 'meter':
        return Icons.speed;
      default:
        return Icons.assignment_outlined;
    }
  }

  String _statusText(Object? status) {
    switch (status) {
      case 'PENDING':
        return 'Pending upload';
      case 'DEMO':
        return 'Demo survey';
      case 'SYNCED':
        return 'Uploaded';
      case 'CONFLICT_FLAGGED':
        return 'Needs review';
      default:
        return status?.toString() ?? 'Unknown';
    }
  }

  Color _statusColor(Object? status) {
    switch (status) {
      case 'SYNCED':
        return Colors.green.shade800;
      case 'CONFLICT_FLAGGED':
        return Colors.red.shade800;
      case 'DEMO':
        return AppTheme.primary;
      default:
        return Colors.orange.shade900;
    }
  }

  Widget _filterChip(String label) {
    return ChoiceChip(
      label: Text(label),
      selected: _selectedFilter == label,
      onSelected: (_) {
        setState(() {
          _selectedFilter = label;
        });
      },
    );
  }

  List<Map<String, Object?>> _filterSurveys(
      List<Map<String, Object?>> surveys,
      ) {
    if (_selectedFilter == 'Pending') {
      return surveys.where((survey) =>
      survey['sync_status'] == 'PENDING'
      ).toList();
    }

    if (_selectedFilter == 'Demo') {
      return surveys.where((survey) =>
      survey['sync_status'] == 'DEMO'
      ).toList();
    }

    return surveys;
  }

  Widget _assetCard(Map<String, Object?> survey) {
    final status = survey['sync_status'];
    final color = _statusColor(status);

    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: ListTile(
        contentPadding: const EdgeInsets.all(12),

        leading: CircleAvatar(
          backgroundColor:
          const Color(0xFFEAF2FC),
          child: Icon(
            _assetIcon(survey['asset_type']),
            color: AppTheme.primary,
          ),
        ),

        title: Text(
          '${survey['asset_id']}',
          style: const TextStyle(
            fontWeight: FontWeight.bold,
          ),
        ),

        subtitle: Column(
          crossAxisAlignment:
          CrossAxisAlignment.start,
          children: [
            Text(
              _typeName(survey['asset_type']),
            ),
            const SizedBox(height: 6),
            Text(
              _statusText(status),
              style: TextStyle(
                color: color,
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        ),

        trailing:
        const Icon(Icons.chevron_right),

        onTap: () async {
          final focusId = await Navigator.push<String>(
            context,
            MaterialPageRoute(builder: (_) => AssetDetailsScreen(survey: survey)),
          );
          if (mounted && focusId != null) Navigator.pop(context, focusId);
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(
          widget.showAll
              ? 'My Surveys'
              : 'Pending Sync',
        ),
        actions: [
          IconButton(
            tooltip: 'Refresh',
            onPressed: _refresh,
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),

      body: SafeArea(
        child: FutureBuilder<
            List<Map<String, Object?>>>(
          future: _surveys,
          builder: (context, snapshot) {

            if (snapshot.hasError) {
              return Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Text(
                      'Unable to load surveys',
                    ),
                    TextButton(
                      onPressed: _refresh,
                      child: const Text('Retry'),
                    ),
                  ],
                ),
              );
            }

            if (!snapshot.hasData) {
              return const Center(
                child: CircularProgressIndicator(),
              );
            }

            final allSurveys = snapshot.data!;

            final pendingCount =
                allSurveys.where((survey) =>
                survey['sync_status'] == 'PENDING'
                ).length;

            final demoCount =
                allSurveys.where((survey) =>
                survey['sync_status'] == 'DEMO'
                ).length;

            final filtered =
            _filterSurveys(allSurveys);

            return Column(
              children: [
                Container(
                  width: double.infinity,
                  margin: const EdgeInsets.all(16),
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(
                    color: const Color(0xFFFFF2DC),
                    borderRadius:
                    BorderRadius.circular(12),
                  ),
                  child: Row(
                    children: [
                      const Icon(
                        Icons.cloud_off,
                        color: Color(0xFFB45309),
                        size: 32,
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment:
                          CrossAxisAlignment.start,
                          children: [
                            Text(
                              '$pendingCount assets waiting',
                              style: const TextStyle(
                                fontWeight:
                                FontWeight.bold,
                                fontSize: 17,
                                color:
                                Color(0xFF92400E),
                              ),
                            ),
                            const Text(
                              'Saved on this phone',
                            ),
                            if (demoCount > 0)
                              Text(
                                '$demoCount demo surveys',
                              ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),

                Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 16,
                  ),
                  child: Wrap(
                    spacing: 8,
                    children: [
                      _filterChip('All'),
                      _filterChip('Pending'),
                      _filterChip('Demo'),
                    ],
                  ),
                ),

                const SizedBox(height: 12),

                Expanded(
                  child: RefreshIndicator(
                    onRefresh: _refresh,
                    child: ListView.builder(
                      physics:
                      const AlwaysScrollableScrollPhysics(),
                      padding:
                      const EdgeInsets.all(16),
                      itemCount: filtered.isEmpty
                          ? 1
                          : filtered.length,
                      itemBuilder: (context, index) {
                        if (filtered.isEmpty) {
                          return const Padding(
                            padding:
                            EdgeInsets.all(32),
                            child: Column(
                              children: [
                                Icon(
                                  Icons.inbox_outlined,
                                  size: 64,
                                  color: Colors.grey,
                                ),
                                SizedBox(height: 16),
                                Text(
                                  'No surveys in this category',
                                  textAlign:
                                  TextAlign.center,
                                ),
                              ],
                            ),
                          );
                        }

                        return _assetCard(
                          filtered[index],
                        );
                      },
                    ),
                  ),
                ),

                if (!widget.showAll)
                  Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment:
                      CrossAxisAlignment.stretch,
                      children: [
                        SizedBox(
                          height: 54,
                          child: ElevatedButton.icon(
                            // Enable when backend is ready.
                            onPressed: null,
                            icon: const Icon(Icons.sync),
                            label: Text(
                              'Sync Now ($pendingCount)',
                            ),
                          ),
                        ),
                        const SizedBox(height: 8),
                        const Text(
                          'Server connection not configured yet',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            color: Colors.grey,
                            fontSize: 12,
                          ),
                        ),
                      ],
                    ),
                  ),
              ],
            );
          },
        ),
      ),
    );
  }
}
