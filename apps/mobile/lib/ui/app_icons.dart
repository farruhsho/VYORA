import 'package:flutter/widgets.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// Icon of the product: a Lucide outline and, where a selected state exists, a filled shape (BRAND 7).
@immutable
final class AppIcon {
  const AppIcon(this.outline, {this.filled});

  final IconData outline;

  /// Path data on a 24 x 24 grid.
  final String? filled;
}

/// Media icons and sliders never mirror in right-to-left languages; the arrows of navigation do (`…Dir`).
abstract final class AppIcons {
  static const forYou = AppIcon(
    LucideIcons.house,
    filled:
        'M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2h-4v-8a1 1 0 0 0-1-1h-4'
        'a1 1 0 0 0-1 1v8H5a2 2 0 0 1-2-2z',
  );
  static const like = AppIcon(
    LucideIcons.heart,
    filled:
        'M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313'
        'a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5',
  );
  static const bookmark = AppIcon(
    LucideIcons.bookmark,
    filled: 'm19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z',
  );
  static const discover = AppIcon(LucideIcons.compass);
  static const rewards = AppIcon(LucideIcons.coins);
  static const profile = AppIcon(LucideIcons.userRound);
  static const search = AppIcon(LucideIcons.search);
  static const share = AppIcon(LucideIcons.share2);
  static const episodes = AppIcon(LucideIcons.listVideo);
  static const more = AppIcon(LucideIcons.ellipsisVertical);
  static const report = AppIcon(LucideIcons.flag);
  static const captions = AppIcon(LucideIcons.captions);
  static const languages = AppIcon(LucideIcons.languages);
  static const speed = AppIcon(LucideIcons.gauge);
  static const soundOn = AppIcon(LucideIcons.volume2);
  static const soundOff = AppIcon(LucideIcons.volumeX);
  static const play = AppIcon(
    LucideIcons.play,
    filled:
        'M6 4.8v14.4a1.2 1.2 0 0 0 1.84 1.02l11.2-7.2a1.2 1.2 0 0 0 0-2.04l-11.2-7.2A1.2 1.2 0 0 0 6 4.8z',
  );
  static const pause = AppIcon(
    LucideIcons.pause,
    filled:
        'M7 4h2.5a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zm7.5 0H17a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-2.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z',
  );
  static const up = AppIcon(LucideIcons.chevronUp);
  static const down = AppIcon(LucideIcons.chevronDown);
  static const back = AppIcon(LucideIcons.arrowLeftDir);
  static const forward = AppIcon(LucideIcons.chevronRightDir);
  static const close = AppIcon(LucideIcons.x);
  static const check = AppIcon(LucideIcons.check);
  static const checkCircle = AppIcon(LucideIcons.circleCheck);
  static const minus = AppIcon(LucideIcons.minus);
  static const info = AppIcon(LucideIcons.info);
  static const alert = AppIcon(LucideIcons.triangleAlert);
  static const error = AppIcon(LucideIcons.circleAlert);
  static const offline = AppIcon(LucideIcons.wifiOff);
  static const lock = AppIcon(LucideIcons.lock);
  static const unlocked = AppIcon(LucideIcons.lockOpen);
  static const premium = AppIcon(LucideIcons.crown);
  static const watchAd = AppIcon(LucideIcons.tvMinimalPlay);
  static const gift = AppIcon(LucideIcons.gift);
  static const bell = AppIcon(LucideIcons.bell);
  static const show = AppIcon(LucideIcons.eye);
  static const hide = AppIcon(LucideIcons.eyeOff);
  static const settings = AppIcon(LucideIcons.settings);
  static const clock = AppIcon(LucideIcons.clock);
  static const region = AppIcon(LucideIcons.globe);
  static const update = AppIcon(LucideIcons.download);
  static const notFound = AppIcon(LucideIcons.searchX);
  static const refund = AppIcon(LucideIcons.undo2);
  static const ai = AppIcon(LucideIcons.sparkles);
}

/// Decorative: the widget around it carries the name for screen readers.
class AppIconView extends StatelessWidget {
  const AppIconView(this.icon, {this.size = 24, this.color, this.filled = false, super.key});

  final AppIcon icon;
  final double size;
  final Color? color;
  final bool filled;

  @override
  Widget build(BuildContext context) {
    final color = this.color ?? IconTheme.of(context).color ?? DefaultTextStyle.of(context).style.color!;
    final path = icon.filled;
    if (!filled || path == null) {
      return ExcludeSemantics(
        child: Icon(icon.outline, size: size, color: color),
      );
    }
    return _Shape('<path d="$path"/>', size: size, color: color);
  }
}

/// The coin of the product: a disc with an inset spark. Drawn here until the brand set has a final one.
class AppCoinIcon extends StatelessWidget {
  const AppCoinIcon({this.size = 20, this.color, super.key});

  final double size;
  final Color? color;

  static const _shape =
      '<path fill-rule="evenodd" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 1.8a8.2 8.2 0 1 1 0 16.4 8.2 8.2 0 0 1 0-16.4z"/>'
      '<path fill-rule="evenodd" d="M12 5.3a6.7 6.7 0 1 0 0 13.4 6.7 6.7 0 0 0 0-13.4zm0 2.1c.42 2.67 1.93 4.18 4.6 4.6'
      '-2.67.42-4.18 1.93-4.6 4.6-.42-2.67-1.93-4.18-4.6-4.6 2.67-.42 4.18-1.93 4.6-4.6z"/>';

  @override
  Widget build(BuildContext context) =>
      _Shape(_shape, size: size, color: color ?? IconTheme.of(context).color ?? const Color(0xFFFFFFFF));
}

class _Shape extends StatelessWidget {
  const _Shape(this.shape, {required this.size, required this.color});

  final String shape;
  final double size;
  final Color color;

  @override
  Widget build(BuildContext context) => SvgPicture.string(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">$shape</svg>',
    width: size,
    height: size,
    excludeFromSemantics: true,
    colorFilter: ColorFilter.mode(color, BlendMode.srcIn),
  );
}
