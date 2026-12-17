import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/providers.dart';
import '../../core/api/api_exception.dart';
import '../../generated/models.g.dart';
import '../../theme/app_theme.dart';
import '../../ui/app_button.dart';
import '../../ui/app_feedback.dart';
import '../../ui/app_form.dart';
import '../../ui/app_icons.dart';
import '../../ui/app_labels.dart';
import '../../ui/app_media_cards.dart';
import '../../ui/app_navigation.dart';
import '../common/catalog_view.dart';
import '../common/device_data.dart';
import '../common/page_states.dart';

/// V06. Suggestions while typing, results after Enter or a suggestion, and the last searches of this device.
class SearchScreen extends ConsumerStatefulWidget {
  const SearchScreen({this.query, super.key});

  final String? query;

  @override
  ConsumerState<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends ConsumerState<SearchScreen> {
  static const _recentKey = DeviceData.recentSearches;
  static const _recentMax = 8;

  late final _text = TextEditingController(text: widget.query);
  Timer? _debounce;
  SearchSuggestions? _suggestions;
  SearchResultPage? _results;

  /// Every page of the results so far; the next one loads near the end.
  List<SeriesCard> _items = const [];
  String? _cursor;
  bool _isLoadingMore = false;
  ApiException? _moreError;
  List<String> _recent = const [];
  Object? _error;
  bool _isLoading = false;
  int _request = 0;

  @override
  void initState() {
    super.initState();
    unawaited(_loadRecent());
    if (widget.query case final query? when query.trim().isNotEmpty) unawaited(_search(query));
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _text.dispose();
    super.dispose();
  }

  Future<void> _loadRecent() async {
    final stored = await ref.read(localStoreProvider).read(_recentKey);
    if (stored == null || !mounted) return;
    try {
      setState(() => _recent = [for (final item in jsonDecode(stored) as List<Object?>) '$item']);
    } on FormatException {
      await ref.read(localStoreProvider).delete(_recentKey);
    }
  }

  Future<void> _remember(String query) async {
    _recent = [query, ..._recent.where((item) => item != query)].take(_recentMax).toList();
    await ref.read(localStoreProvider).write(_recentKey, jsonEncode(_recent));
  }

  Future<void> _clearRecent() async {
    setState(() => _recent = const []);
    await ref.read(localStoreProvider).delete(_recentKey);
  }

  void _changed(String text) {
    _debounce?.cancel();
    setState(() {
      _results = null;
      _error = null;
    });
    if (text.trim().length < 2) return setState(() => _suggestions = null);
    _debounce = Timer(const Duration(milliseconds: 250), () => unawaited(_suggest(text.trim())));
  }

  Future<void> _suggest(String query) async {
    final request = ++_request;
    try {
      final suggestions = await ref.read(apiProvider).catalog.suggestSearch(q: query, limit: 8);
      if (mounted && request == _request) setState(() => _suggestions = suggestions);
    } on ApiException {
      // Suggestions are a help; the search itself still works with Enter.
      return;
    }
  }

  Future<void> _search(String query) async {
    final text = query.trim();
    if (text.isEmpty) return;
    _debounce?.cancel();
    final request = ++_request;
    setState(() {
      _isLoading = true;
      _error = null;
      _suggestions = null;
    });
    unawaited(_remember(text));
    try {
      final results = await ref.read(apiProvider).catalog.search(q: text);
      if (mounted && request == _request) {
        setState(() {
          _results = results;
          _items = results.items;
          _cursor = results.nextCursor;
          _moreError = null;
        });
      }
    } on ApiException catch (e) {
      if (mounted && request == _request) setState(() => _error = e);
    } finally {
      if (mounted && request == _request) setState(() => _isLoading = false);
    }
  }

  Future<void> _loadMore() async {
    final cursor = _cursor;
    final query = _results == null ? '' : _text.text.trim();
    if (cursor == null || query.isEmpty || _isLoadingMore) return;
    final request = _request;
    setState(() {
      _isLoadingMore = true;
      _moreError = null;
    });
    try {
      final page = await ref.read(apiProvider).catalog.search(q: query, cursor: cursor);
      if (!mounted || request != _request) return;
      setState(() {
        _items = [..._items, ...page.items];
        _cursor = page.nextCursor;
      });
    } on ApiException catch (e) {
      // What is there stays; the button below tries again.
      if (mounted && request == _request) setState(() => _moreError = e);
    } finally {
      if (mounted && request == _request) setState(() => _isLoadingMore = false);
    }
  }

  void _searchFor(String query) {
    _text.text = query;
    unawaited(_search(query));
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final t = context.tokens;
    final results = _results;
    final suggestions = _suggestions;
    Widget poster(SeriesCard series) => AppSeriesPoster.row(
      seriesView(context, series, width: 56),
      onPressed: () => context.push('/series/${series.slug}'),
    );

    return Scaffold(
      appBar: AppTopBar(
        center: AppSearchBar(
          controller: _text,
          placeholder: l10n.searchPlaceholder,
          autofocus: widget.query == null,
          loading: _isLoading,
          onChanged: _changed,
          onSubmitted: (query) => unawaited(_search(query)),
        ),
      ),
      body: NotificationListener<ScrollNotification>(
        onNotification: (scroll) {
          if (scroll.metrics.extentAfter < 600) unawaited(_loadMore());
          return false;
        },
        child: ListView(
          padding: const EdgeInsets.all(AppSpacing.s4),
          children: [
            const OfflineBanner(padding: EdgeInsets.only(bottom: AppSpacing.s3)),
            if (_error case final error?)
              ErrorView(error: error, onRetry: () => unawaited(_search(_text.text)))
            else if (results != null) ...[
              if (results.items.isEmpty) ...[
                AppEmptyState(
                  icon: AppIcons.search,
                  title: l10n.searchNothing(_text.text.trim()),
                  body: l10n.searchNothingBody,
                ),
                if (results.fallback.isNotEmpty) ...[
                  Text(l10n.searchPopular, style: context.text.titleMd.copyWith(color: t.textPrimary)),
                  const SizedBox(height: AppSpacing.s3),
                  for (final series in results.fallback) poster(series),
                ],
              ] else ...[
                // SCREENS V06 Deg: the search index is down and only the beginnings of titles were compared.
                if (results.matching == SearchResultPageMatching.titlePrefix) ...[
                  AppBanner(body: l10n.searchTitleMatchesOnly),
                  const SizedBox(height: AppSpacing.s3),
                ],
                Text(
                  l10n.searchCount(results.totalCount),
                  style: context.text.labelMd.copyWith(color: t.textSecondary),
                ),
                const SizedBox(height: AppSpacing.s3),
                for (final series in _items)
                  Padding(
                    padding: const EdgeInsets.only(bottom: AppSpacing.s3),
                    child: poster(series),
                  ),
                if (_isLoadingMore) const Center(child: AppSpinner()),
                if (_moreError != null)
                  Center(
                    child: AppButton(
                      label: l10n.actionRetry,
                      variant: AppButtonVariant.secondary,
                      onPressed: () => unawaited(_loadMore()),
                    ),
                  ),
              ],
            ] else if (suggestions != null) ...[
              if (suggestions.genres.isNotEmpty)
                Wrap(
                  spacing: AppSpacing.s2,
                  runSpacing: AppSpacing.s2,
                  children: [
                    for (final genre in suggestions.genres)
                      AppChip(
                        label: genre.name_,
                        onPressed: () => context.push('/discover/genre/${genre.slug}'),
                      ),
                  ],
                ),
              for (final series in suggestions.series)
                _SearchRow(
                  label: series.title,
                  icon: AppIcons.search,
                  onPressed: () => context.push('/series/${series.slug}'),
                ),
            ] else if (_recent.isNotEmpty) ...[
              Row(
                children: [
                  Expanded(
                    child: Text(
                      l10n.searchRecent,
                      style: context.text.titleMd.copyWith(color: t.textPrimary),
                    ),
                  ),
                  AppButton(
                    label: l10n.searchClear,
                    variant: AppButtonVariant.link,
                    onPressed: () => unawaited(_clearRecent()),
                  ),
                ],
              ),
              for (final query in _recent)
                _SearchRow(label: query, icon: AppIcons.clock, onPressed: () => _searchFor(query)),
            ],
          ],
        ),
      ),
    );
  }
}

/// A suggestion or a recent search.
class _SearchRow extends StatelessWidget {
  const _SearchRow({required this.label, required this.icon, required this.onPressed});

  final String label;
  final AppIcon icon;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) => AppButton(
    label: label,
    variant: AppButtonVariant.ghost,
    iconStart: icon,
    fullWidth: true,
    onPressed: onPressed,
  );
}
