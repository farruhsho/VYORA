import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/providers.dart';
import '../../core/api/api_exception.dart';
import '../../core/language/language_controller.dart';
import '../../generated/models.g.dart';
import '../../theme/app_theme.dart';
import '../../ui/app_button.dart';
import '../../ui/app_feedback.dart';
import '../../ui/app_format.dart';
import '../../ui/app_icons.dart';
import '../../ui/app_navigation.dart';
import '../auth/sign_in_flow.dart';
import '../common/page_states.dart';
import '../profile/profile_screen.dart';

final _documentProvider = FutureProvider.autoDispose.family<LegalDocument, LegalDocumentParam>((
  ref,
  document,
) {
  return ref
      .watch(apiProvider)
      .users
      .getLegalDocument(document: document, locale: ref.watch(languageProvider).code);
});

LegalDocumentParam? legalParam(String? slug) =>
    LegalDocumentParam.values.where((doc) => doc.wire == slug).firstOrNull;

LegalDocumentParam? _paramOf(LegalDocType type) => switch (type) {
  LegalDocType.terms => LegalDocumentParam.terms,
  LegalDocType.privacy => LegalDocumentParam.privacy,
  LegalDocType.communityGuidelines => LegalDocumentParam.guidelines,
  LegalDocType.openSourceLicenses => LegalDocumentParam.licenses,
  LegalDocType.creatorTerms => LegalDocumentParam.creatorTerms,
  LegalDocType.coinRefundPolicy => LegalDocumentParam.coinRefunds,
  LegalDocType.unknown => null,
};

/// A legal document in the language of the app, as the server has it. Markdown is shown as plain paragraphs.
class LegalScreen extends ConsumerWidget {
  const LegalScreen({required this.document, super.key});

  final LegalDocumentParam document;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = context.tokens;
    final l10n = context.l10n;
    final value = ref.watch(_documentProvider(document));
    return Scaffold(
      appBar: AppTopBar(title: value.value?.title ?? ''),
      body: AsyncBody(
        value: value,
        onRetry: () => retryPage(ref, () => ref.invalidate(_documentProvider(document))),
        data: (context, document) => SelectionArea(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(AppSpacing.s4, AppSpacing.s2, AppSpacing.s4, AppSpacing.s16),
            children: [
              Text(
                l10n.legalVersion(document.version, AppFormat.of(context).date(document.effectiveAt)),
                style: context.text.caption.copyWith(color: t.textSecondary),
              ),
              const SizedBox(height: AppSpacing.s4),
              for (final paragraph in document.bodyMarkdown.split(RegExp(r'\n\s*\n')))
                if (paragraph.trim().isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(bottom: AppSpacing.s3),
                    child: Text(
                      paragraph.trim().replaceAll(RegExp(r'^#+\s*|\*\*'), ''),
                      style: paragraph.trimLeft().startsWith('#')
                          ? context.text.titleMd.copyWith(color: t.textPrimary)
                          : context.text.bodyMd.copyWith(color: t.textPrimary),
                    ),
                  ),
            ],
          ),
        ),
      ),
    );
  }
}

/// New versions of documents that must be accepted before coins or money move (BR-1501). The server lists them.
class AcceptTermsScreen extends ConsumerStatefulWidget {
  const AcceptTermsScreen({this.next, super.key});

  final String? next;

  @override
  ConsumerState<AcceptTermsScreen> createState() => _AcceptTermsScreenState();
}

class _AcceptTermsScreenState extends ConsumerState<AcceptTermsScreen> {
  bool _isBusy = false;

  Future<void> _accept(List<MePendingDocumentsItem> pending) async {
    setState(() => _isBusy = true);
    final users = ref.read(apiProvider).users;
    final gate = ref.read(appGateProvider.notifier);
    try {
      await users.acceptLegalDocuments(
        body: AcceptLegalDocumentsRequest(
          documents: [for (final doc in pending) LegalVersionRef(docType: doc.docType, version: doc.version)],
          locale: context.l10n.localeName,
        ),
      );
      gate.open();
      ref.invalidate(meProvider);
      if (mounted) context.go(safeNext(widget.next));
    } on ApiException catch (e) {
      if (mounted) showActionError(context, e);
    } finally {
      if (mounted) setState(() => _isBusy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final t = context.tokens;
    final me = ref.watch(meProvider);
    return Scaffold(
      appBar: AppTopBar(title: l10n.legalAcceptTitle),
      body: AsyncBody(
        value: me,
        onRetry: () => retryPage(ref, () => ref.invalidate(meProvider)),
        data: (context, me) {
          final pending = me?.pendingDocuments ?? const <MePendingDocumentsItem>[];
          return ListView(
            padding: const EdgeInsets.all(AppSpacing.s4),
            children: [
              Text(l10n.legalAcceptBody, style: context.text.bodyMd.copyWith(color: t.textPrimary)),
              const SizedBox(height: AppSpacing.s4),
              for (final doc in pending)
                if (_paramOf(doc.docType) case final param?)
                  AppButton(
                    label: switch (doc.docType) {
                      LegalDocType.terms => l10n.legalTerms,
                      LegalDocType.privacy => l10n.legalPrivacy,
                      LegalDocType.communityGuidelines => l10n.legalGuidelines,
                      _ => l10n.legalOther,
                    },
                    variant: AppButtonVariant.link,
                    iconEnd: AppIcons.forward,
                    onPressed: () => context.push('/legal/${param.wire}'),
                  ),
              const SizedBox(height: AppSpacing.s5),
              AppButton.primary(
                label: l10n.legalAccept,
                size: AppButtonSize.lg,
                fullWidth: true,
                loading: _isBusy,
                onPressed: _isBusy || pending.isEmpty ? null : () => unawaited(_accept(pending)),
              ),
            ],
          );
        },
      ),
    );
  }
}

/// The account is suspended: why, until when, and what still works (NAVIGATION 5.4).
class AccountSuspendedScreen extends ConsumerWidget {
  const AccountSuspendedScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = context.l10n;
    final suspension = ref.watch(meProvider).value?.suspension;
    final until = suspension?.until;
    return Scaffold(
      body: SafeArea(
        child: AppEmptyState(
          icon: AppIcons.alert,
          title: l10n.suspendedTitle,
          body: [
            if (until == null) l10n.suspendedBody else l10n.suspendedUntil(AppFormat.of(context).date(until)),
            ?suspension?.reason,
          ].join('\n\n'),
          action: AppButton(label: l10n.accountSignOut, onPressed: () => unawaited(signOut(ref))),
          secondaryAction: AppButton(
            label: l10n.legalTerms,
            variant: AppButtonVariant.ghost,
            onPressed: () => context.push('/legal/terms'),
          ),
        ),
      ),
    );
  }
}
