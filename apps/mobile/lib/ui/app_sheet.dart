import 'package:flutter/material.dart';

import '../theme/app_theme.dart';
import 'app_icon_button.dart';
import 'app_icons.dart';
import 'app_sheet_route.dart';

/// COMPONENTS 5.2. Comes from the bottom on phones and from the side on wide screens. Closes with the button, by pulling it
/// down, by a tap outside and with Android back.
Future<T?> showAppSheet<T>(
  BuildContext context, {
  required String title,
  required WidgetBuilder builder,
  bool isOverVideo = false,
  bool dismissible = true,
}) {
  Widget panel(BuildContext context, {required bool fromSide}) {
    final sheet = AppSheetPanel(
      title: title,
      fromSide: fromSide,
      child: Builder(builder: builder),
    );
    return isOverVideo ? MediaTheme(child: sheet) : sheet;
  }

  final navigator = Navigator.of(context, rootNavigator: true);
  final themes = InheritedTheme.capture(from: context, to: navigator.context);
  if (context.isWide) {
    return navigator.push(
      _SideSheetRoute<T>(
        reduceMotion: MediaQuery.disableAnimationsOf(context),
        barrierDismissible: dismissible,
        barrierLabel: MaterialLocalizations.of(context).modalBarrierDismissLabel,
        barrierColor: context.tokens.overlayScrim,
        pageBuilder: (context, _, _) => Align(
          alignment: AlignmentDirectional.centerEnd,
          child: SizedBox(
            width: 440,
            height: double.infinity,
            child: themes.wrap(panel(context, fromSide: true)),
          ),
        ),
      ),
    );
  }
  return navigator.push(
    AppSheetRoute<T>(
      reduceMotion: MediaQuery.disableAnimationsOf(context),
      barrierColor: context.tokens.overlayScrim,
      barrierLabel: MaterialLocalizations.of(context).modalBarrierDismissLabel,
      barrierDismissible: dismissible,
      builder: (context) => themes.wrap(Builder(builder: (context) => panel(context, fromSide: false))),
    ),
  );
}

/// The surface of a sheet. Public so that the gallery and tests can show it without opening a route.
class AppSheetPanel extends StatelessWidget {
  const AppSheetPanel({required this.title, required this.child, this.fromSide = false, super.key});

  final String title;
  final Widget child;
  final bool fromSide;

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;
    final media = MediaQuery.of(context);
    return Material(
      color: tokens.surface2,
      clipBehavior: Clip.antiAlias,
      borderRadius: fromSide ? null : const BorderRadius.vertical(top: Radius.circular(AppRadii.sheet)),
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxHeight: fromSide ? double.infinity : media.size.height - media.viewPadding.top - AppSpacing.s6,
        ),
        child: Padding(
          padding: EdgeInsets.only(bottom: media.viewInsets.bottom),
          child: SafeArea(
            top: fromSide,
            child: Column(
              mainAxisSize: fromSide ? MainAxisSize.max : MainAxisSize.min,
              children: [
                if (!fromSide)
                  Padding(
                    padding: const EdgeInsets.only(top: AppSpacing.s2),
                    child: Container(
                      width: 36,
                      height: 4,
                      decoration: BoxDecoration(
                        color: tokens.borderStrong,
                        borderRadius: BorderRadius.circular(AppRadii.full),
                      ),
                    ),
                  ),
                Padding(
                  padding: const EdgeInsetsDirectional.fromSTEB(
                    AppSpacing.s6,
                    AppSpacing.s2,
                    AppSpacing.s3,
                    0,
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: Semantics(
                          header: true,
                          namesRoute: true,
                          child: Text(title, style: context.text.titleLg.copyWith(color: tokens.textPrimary)),
                        ),
                      ),
                      AppIconButton(
                        icon: AppIcons.close,
                        label: context.l10n.actionClose,
                        onPressed: () => Navigator.maybePop(context),
                      ),
                    ],
                  ),
                ),
                Flexible(
                  child: SingleChildScrollView(
                    padding: const EdgeInsetsDirectional.fromSTEB(
                      AppSpacing.s6,
                      AppSpacing.s3,
                      AppSpacing.s6,
                      AppSpacing.s6,
                    ),
                    child: child,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// From the side on wide screens: in 280 ms `enter`, out 200 ms with `standard` played backwards (QUALITY_BAR). Reduced motion
/// fades in 100 ms instead.
class _SideSheetRoute<T> extends RawDialogRoute<T> {
  _SideSheetRoute({
    required this.reduceMotion,
    required super.pageBuilder,
    required super.barrierDismissible,
    required super.barrierLabel,
    required super.barrierColor,
  }) : super(
         transitionDuration: reduceMotion ? AppDurations.fadeReduced : AppDurations.moderate,
         transitionBuilder: (context, animation, _, child) {
           if (reduceMotion) return FadeTransition(opacity: animation, child: child);
           final towardsEnd = Directionality.of(context) == TextDirection.ltr ? 1.0 : -1.0;
           return SlideTransition(
             position: Tween(begin: Offset(towardsEnd, 0), end: Offset.zero).animate(
               CurvedAnimation(
                 parent: animation,
                 curve: AppEasings.enter,
                 reverseCurve: AppEasings.standard.flipped,
               ),
             ),
             child: child,
           );
         },
       );

  final bool reduceMotion;

  @override
  Duration get reverseTransitionDuration => reduceMotion ? AppDurations.fadeReduced : AppDurations.base;
}
