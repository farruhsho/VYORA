import '../generated/contract.g.dart';

/// Result of a link from outside the app.
sealed class DeepLink {
  const DeepLink();
}

/// Open this page. [language] is the language of the link; it never changes the setting of the person.
final class DeepLinkPage extends DeepLink {
  const DeepLinkPage(this.location, {this.language});

  final String location;
  final LaunchLocale? language;
}

/// Only exists on the web: staff areas, short links, legal pages.
final class DeepLinkWeb extends DeepLink {
  const DeepLinkWeb(this.uri);

  final Uri uri;
}

const _webOnly = ['go', 'studio', 'admin', 'api', 'legal', 'copyright-notice', 'delete-account'];

/// Turns a web address into a page of the app (NAVIGATION 7): the same path without the language.
DeepLink resolveDeepLink(Uri uri) {
  final segments = [...uri.pathSegments.where((segment) => segment.isNotEmpty)];
  LaunchLocale? language;
  if (segments.isNotEmpty) {
    language = LaunchLocale.values
        .where((locale) => locale.urlSegment == segments.first.toLowerCase())
        .firstOrNull;
    if (language != null) segments.removeAt(0);
  }
  if (segments.isEmpty) return DeepLinkPage('/', language: language);
  // "legal/accept" is a page of the app that nobody links to from outside.
  if (_webOnly.contains(segments.first)) return DeepLinkWeb(uri);

  final parameters = {...uri.queryParameters};
  if (segments.first == 'r' && segments.length == 2) {
    return DeepLinkPage(
      Uri(path: '/register', queryParameters: {...parameters, 'ref': segments[1]}).toString(),
      language: language,
    );
  }
  return DeepLinkPage(
    Uri(
      // A leading slash keeps "//host" in a link from becoming an address.
      path: '/${segments.map(Uri.encodeComponent).join('/')}',
      queryParameters: parameters.isEmpty ? null : parameters,
    ).toString(),
    language: language,
  );
}
