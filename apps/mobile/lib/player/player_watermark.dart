import 'dart:math' as math;
import 'dart:ui' show ImageFilter;

import 'package:flutter/widgets.dart';
import 'package:flutter_svg/flutter_svg.dart';

/// The DASTOVIA wordmark of the web app (apps/web/src/components/brand/Logo.tsx, WORDMARK), on its 994 x 166 grid.
const _wordmarkPaths =
    '<path d="M70 0L0 0L0 8C6 18 7 42 7 80C7 118 6 142 0 152L0 160L70 160C114.183 160 150 124.183 150 80C150 35.817 114.183 0 70 0ZM113.518 90.9C106.704 120 80.551 140.431 50.667 140L38.667 140L79 19C105.968 31.881 120.332 61.8 113.518 90.9Z"/>'
    '<path d="M220 160L279 160L279 151C257 130 229 68 216 0L193 0C181 68 165 130 147 151L147 160L178 160C182.415 147.345 186.223 134.516 189.603 121.769C199.573 121.545 208.527 121.764 216.465 122.569C217.663 135.01 218.871 147.585 220 160ZM214.398 101L194.788 101C200.281 77.703 204.64 55.164 209 35C210.107 54.366 212.132 77.1 214.398 101Z"/>'
    '<path d="M373 4C362 -1 350 -3 338 -3C306 -3 286 16 286 47C286 84 344 99 344 123C344 135 337 142 328 142C314 142 303 132 295 113L295 156C306 161 318 163 330 163C362 163 382 144 382 113C382 76 324 61 324 37C324 25 331 18 340 18C354 18 365 28 373 47Z"/>'
    '<path d="M395 0L505 0L505 44C497 29 485 22 470 21L470 80C470 120 472 142 479 152L479 160L421 160L421 152C428 142 430 120 430 80L430 21C415 22 403 29 395 44Z"/>'
    '<path d="M652 80C652 34.16 621.108 -3 583 -3C544.892 -3 514 34.16 514 80C514 125.84 544.892 163 583 163C621.108 163 652 125.84 652 80ZM617.313 80C617.313 104.93 604.306 128.054 583 141C561.694 128.054 548.687 104.93 548.687 80C548.687 55.07 561.694 31.946 583 19C604.306 31.946 617.313 55.07 617.313 80Z"/>'
    '<path d="M646 0L705 0C709 44 714 90 716 125C724 88 732 43 747 0L778 0L778 9C760 30 744 92 732 160L709 160C696 92 668 30 646 9Z"/>'
    '<path d="M793 0L847 0L847 8C841 18 840 42 840 80C840 118 841 142 847 152L847 160L793 160L793 152C799 142 800 118 800 80C800 42 799 18 793 8Z"/>'
    '<path d="M935 160L994 160L994 151C972 130 944 68 931 0L908 0C896 68 880 130 862 151L862 160L893 160C897.415 147.345 901.223 134.516 904.603 121.769C914.573 121.545 923.527 121.764 931.465 122.569C932.663 135.01 933.871 147.585 935 160ZM929.398 101L909.788 101C915.281 77.703 919.64 55.164 924 35C925.107 54.366 927.132 77.1 929.398 101Z"/>';

const _wordmarkSvg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -3 994 166" fill="#fff">$_wordmarkPaths</svg>';

/// Our faint wordmark at the bottom centre of every episode (founder, 2026-12-20), as on the web
/// (`components/player/Watermark.tsx`): about a quarter white with a soft dark edge, so it reads on a bright frame too;
/// 22 % of the frame wide, 64 to 120 px. It belongs to the picture: it stays while the controls leave, takes no touch
/// and is not read out. Downloads carry the same mark burned in.
class PlayerWatermark extends StatelessWidget {
  const PlayerWatermark({required this.frameWidth, super.key});

  final double frameWidth;

  static const opacity = 0.24;
  static const widthShare = 0.22;
  static const minWidth = 64.0;
  static const maxWidth = 120.0;

  static double widthFor(double frameWidth) =>
      math.min(maxWidth, math.max(minWidth, frameWidth * widthShare));

  @override
  Widget build(BuildContext context) {
    final width = widthFor(frameWidth);
    final height = width * 166 / 994;
    Widget mark(Color color) => SvgPicture.string(
      _wordmarkSvg,
      width: width,
      height: height,
      excludeFromSemantics: true,
      colorFilter: ColorFilter.mode(color, BlendMode.srcIn),
    );
    return IgnorePointer(
      child: ExcludeSemantics(
        child: Opacity(
          opacity: opacity,
          child: SizedBox(
            width: width,
            height: height,
            child: Stack(
              clipBehavior: Clip.none,
              children: [
                ImageFiltered(
                  imageFilter: ImageFilter.blur(sigmaX: 1.5, sigmaY: 1.5),
                  child: mark(const Color(0x59000000)),
                ),
                mark(const Color(0xFFFFFFFF)),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
