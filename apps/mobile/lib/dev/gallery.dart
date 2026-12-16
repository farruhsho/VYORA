import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../core/language/language_controller.dart';
import '../theme/app_theme.dart';
import '../ui/app_account.dart';
import '../ui/app_button.dart';
import '../ui/app_dialog.dart';
import '../ui/app_feedback.dart';
import '../ui/app_form.dart';
import '../ui/app_format.dart';
import '../ui/app_icon_button.dart';
import '../ui/app_icons.dart';
import '../ui/app_labels.dart';
import '../ui/app_media_cards.dart';
import '../ui/app_money.dart';
import '../ui/app_navigation.dart';
import '../ui/app_options.dart';
import '../ui/app_rewards.dart';
import '../ui/app_sheet.dart';
import 'gallery_player.dart';

/// All widgets of the kit with sample values, to look at and to test. Development flavour only: the router of a production
/// build has no such page. Open `/dev/kit?section=money`.
class GalleryScreen extends ConsumerWidget {
  const GalleryScreen({this.section, super.key});

  final String? section;

  static const sections = <String, List<Widget>>{
    'actions': [_Buttons(), _IconButtons()],
    'forms': [_Fields(), _Choices()],
    'navigation': [_Navigation()],
    'labels': [_Labels()],
    'media': [_Posters(), _Episodes()],
    'money': [_Balances(), _Store(), _Ledger()],
    'locked': [_Locked()],
    'rewards': [_Rewards()],
    'account': [_Account()],
    'feedback': [_Feedback()],
    'type': [_Type()],
  };

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final current = section ?? 'actions';
    if (current == 'player') return const GalleryPlayer();
    final language = ref.watch(languageProvider);
    return Scaffold(
      appBar: AppTopBar(
        title: 'Kit: $current',
        actions: [
          Padding(
            padding: const EdgeInsetsDirectional.only(end: AppSpacing.s3),
            child: AppBadge(label: 'Sample · ${language.code}', variant: AppBadgeVariant.hot),
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(AppSpacing.s4, 0, AppSpacing.s4, AppSpacing.s24),
        children: [
          AppTabs<String>(
            variant: AppTabsVariant.pill,
            tabs: [
              for (final name in [...sections.keys, 'player']) AppTab(name, name),
            ],
            value: current,
            onChanged: (name) => context.go('/dev/kit?section=$name'),
          ),
          for (final part in sections[current] ?? const <Widget>[])
            Padding(
              padding: const EdgeInsets.only(top: AppSpacing.s6),
              child: part,
            ),
        ],
      ),
    );
  }
}

class _Group extends StatelessWidget {
  const _Group(this.title, this.children);

  final String title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    spacing: AppSpacing.s3,
    children: [
      Text(title, style: context.text.labelSm.copyWith(color: context.tokens.textTertiary)),
      ...children,
    ],
  );
}

Widget _wrap(List<Widget> children) => Wrap(
  spacing: AppSpacing.s3,
  runSpacing: AppSpacing.s3,
  crossAxisAlignment: WrapCrossAlignment.center,
  children: children,
);

void _nothing() {}

class _Buttons extends StatelessWidget {
  const _Buttons();

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final price = AppFormat.of(context).coins(60);
    return _Group('BUTTON', [
      _wrap([
        AppButton.primary(label: l10n.unlockForCoins(price), onPressed: _nothing),
        AppButton(label: l10n.unlockWatchAd, iconStart: AppIcons.watchAd, onPressed: _nothing),
        AppButton(label: l10n.unlockPlans, variant: AppButtonVariant.premium, onPressed: _nothing),
        AppButton(label: l10n.actionCancel, variant: AppButtonVariant.ghost, onPressed: _nothing),
        AppButton(
          label: l10n.removeItem('Salt & Fire'),
          variant: AppButtonVariant.danger,
          onPressed: _nothing,
          confirm: AppConfirm(
            title: l10n.removeItem('Salt & Fire'),
            body: l10n.offlineBody,
            confirmLabel: l10n.removeItem('Salt & Fire'),
            isDanger: true,
          ),
        ),
        AppButton(label: l10n.actionNotNow, variant: AppButtonVariant.link, onPressed: _nothing),
      ]),
      _wrap([
        AppButton.primary(label: l10n.actionSave, loading: true, onPressed: _nothing),
        AppButton.primary(label: l10n.actionSave, onPressed: null),
        AppButton(label: l10n.actionSave, onPressed: null),
        AppButton(label: l10n.actionSave, size: AppButtonSize.sm, onPressed: _nothing),
        AppButton.primary(label: l10n.actionSave, size: AppButtonSize.lg, onPressed: _nothing),
        AppButton(
          label: l10n.playerNextEpisode,
          iconEnd: AppIcons.forward,
          trailing: const AppPriceTag.coins(60, compact: true),
          onPressed: _nothing,
        ),
      ]),
      AppButton.primary(
        label: l10n.mergeKeep,
        size: AppButtonSize.lg,
        fullWidth: true,
        loading: true,
        onPressed: _nothing,
      ),
    ]);
  }
}

class _IconButtons extends StatefulWidget {
  const _IconButtons();

  @override
  State<_IconButtons> createState() => _IconButtonsState();
}

class _IconButtonsState extends State<_IconButtons> {
  bool _liked = true;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final format = AppFormat.of(context);
    return _Group('ICON BUTTON', [
      _wrap([
        AppIconButton(icon: AppIcons.search, label: 'Search', onPressed: _nothing),
        AppIconButton(icon: AppIcons.bell, label: 'Notifications', hasDot: true, onPressed: _nothing),
        AppIconButton(
          icon: AppIcons.settings,
          label: 'Settings',
          variant: AppIconButtonVariant.tonal,
          onPressed: _nothing,
        ),
        AppIconButton(
          icon: AppIcons.bookmark,
          label: l10n.playerSave,
          selected: true,
          variant: AppIconButtonVariant.tonal,
          onPressed: _nothing,
        ),
        AppIconButton(icon: AppIcons.back, label: l10n.actionBack, onPressed: _nothing),
        AppIconButton(icon: AppIcons.close, label: l10n.actionClose, onPressed: null),
        AppIconButton(icon: AppIcons.more, label: l10n.actionMore, loading: true, onPressed: _nothing),
      ]),
      Container(
        padding: const EdgeInsets.all(AppSpacing.s4),
        decoration: BoxDecoration(
          color: const Color(0xFF3B2A22),
          borderRadius: BorderRadius.circular(AppRadii.card),
        ),
        child: _wrap([
          AppRailButton(
            icon: AppIcons.like,
            label: l10n.playerLike,
            selected: _liked,
            selectedColor: context.tokens.playerLikeActive,
            caption: format.compact(_liked ? 12401 : 12400),
            semanticValue: l10n.countLikes(12400, format.number(12400)),
            onPressed: () => setState(() => _liked = !_liked),
          ),
          AppRailButton(
            icon: AppIcons.bookmark,
            label: l10n.playerSave,
            caption: l10n.playerSave,
            selected: false,
            onPressed: _nothing,
          ),
          AppRailButton(
            icon: AppIcons.share,
            label: l10n.playerShare,
            caption: l10n.playerShare,
            onPressed: _nothing,
          ),
          AppIconButton(
            icon: AppIcons.captions,
            label: l10n.playerSubtitles,
            variant: AppIconButtonVariant.media,
            onPressed: _nothing,
          ),
        ]),
      ),
    ]);
  }
}

class _Fields extends StatelessWidget {
  const _Fields();

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return _Group('INPUT, SELECT, SEARCH', [
      const AppInput(
        label: 'Email',
        type: AppInputType.email,
        isRequired: true,
        placeholder: 'name@example.com',
        helper: 'We send a link to confirm it.',
      ),
      const AppInput(
        label: 'Password',
        type: AppInputType.newPassword,
        isRequired: true,
        error: 'Use at least 10 characters.',
      ),
      const AppInput(label: 'Message', type: AppInputType.multiline, maxLength: 500),
      const _Amount(),
      AppSelect<String>(
        label: l10n.languageTitle,
        value: 'ru',
        options: const [
          AppOption('ru', 'Русский'),
          AppOption('ky', 'Кыргызча'),
          AppOption('ar', 'العربية', locale: Locale('ar')),
        ],
        onChanged: (_) {},
      ),
      AppSearchBar(placeholder: 'Series, genres, people', onChanged: (_) {}),
    ]);
  }
}

class _Amount extends StatefulWidget {
  const _Amount();

  @override
  State<_Amount> createState() => _AmountState();
}

class _AmountState extends State<_Amount> {
  final _controller = TextEditingController(text: '250');

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) =>
      AppInput(label: 'Amount', type: AppInputType.number, controller: _controller, suffix: 'coins');
}

class _Choices extends StatefulWidget {
  const _Choices();

  @override
  State<_Choices> createState() => _ChoicesState();
}

class _ChoicesState extends State<_Choices> {
  bool _autoplay = true;
  bool _consent = false;
  int _speed = 1;
  List<AppLanguageOption> _order = const [
    AppLanguageOption(code: 'ky', endonym: 'Кыргызча'),
    AppLanguageOption(code: 'ru', endonym: 'Русский'),
    AppLanguageOption(code: 'en', endonym: 'English'),
  ];

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return _Group('SWITCH, CHECKBOX, RADIO, LANGUAGES', [
      AppToggle.switcher(
        label: 'Play the next episode',
        description: 'Starts 3 seconds after the end',
        value: _autoplay,
        onChanged: (value) => setState(() => _autoplay = value),
      ),
      const AppToggle.switcher(label: 'Data saver', value: false, onChanged: null),
      AppConsentCheckbox(
        label: 'I accept the Terms and the Privacy Policy',
        links: const [('Terms', _nothing), ('Privacy Policy', _nothing)],
        value: _consent,
        onChanged: (value) => setState(() => _consent = value),
      ),
      AppToggle.checkbox(label: 'Some of a group', value: null, onChanged: (_) {}),
      for (final speed in [1, 2])
        AppToggle.radio(
          label: '$speed x',
          value: _speed == speed,
          onChanged: (_) => setState(() => _speed = speed),
        ),
      AppLanguagePicker(
        offLabel: l10n.playerSubtitlesOff,
        onTurnOff: _nothing,
        value: 'de',
        onChanged: (_) {},
        options: [
          const AppLanguageOption(code: 'de', endonym: 'Deutsch', exonym: 'German'),
          AppLanguageOption(
            code: 'ar',
            endonym: 'العربية',
            exonym: 'Arabic',
            locale: const Locale('ar'),
            badges: [l10n.trackAutoTranslated],
          ),
        ],
      ),
      AppLanguageOrderList(languages: _order, onChanged: (order) => setState(() => _order = order)),
    ]);
  }
}

class _Navigation extends StatefulWidget {
  const _Navigation();

  @override
  State<_Navigation> createState() => _NavigationState();
}

class _NavigationState extends State<_Navigation> {
  int _tab = 0;
  String _section = 'continue';

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final tabs = [
      const AppTab('continue', 'Continue'),
      const AppTab('favorites', 'Favorites', hasDot: true),
      AppTab('history', l10n.searchRecent),
    ];
    final destinations = [
      AppDestination(icon: AppIcons.forYou, label: l10n.tabForYou),
      AppDestination(icon: AppIcons.discover, label: l10n.tabDiscover),
      AppDestination(icon: AppIcons.rewards, label: l10n.tabRewards, hasDot: true),
      AppDestination(icon: AppIcons.bookmark, label: l10n.tabMyList),
      AppDestination(icon: AppIcons.profile, label: l10n.tabProfile),
    ];
    return _Group('TABS, TAB BAR, RAIL, TOP BAR, STEPS', [
      for (final variant in [AppTabsVariant.underline, AppTabsVariant.segmented, AppTabsVariant.pill])
        AppTabs<String>(
          tabs: tabs,
          value: _section,
          variant: variant,
          onChanged: (value) => setState(() => _section = value),
        ),
      AppTopBar(
        title: l10n.languageTitle,
        onBack: _nothing,
        actions: const [AppCoinBalance.chip(balance: 1240, onPressed: _nothing)],
      ),
      AppBottomTabBar(
        destinations: destinations,
        currentIndex: _tab,
        onSelected: (value) => setState(() => _tab = value),
      ),
      SizedBox(
        height: 400,
        child: AppNavRail(
          destinations: destinations,
          currentIndex: _tab,
          onSelected: (value) => setState(() => _tab = value),
        ),
      ),
      const AppStepProgress(current: 2, total: 4),
      AppLoadMore(hasMore: true, loading: false, onLoadMore: () {}),
    ]);
  }
}

class _Labels extends StatelessWidget {
  const _Labels();

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return _Group('BADGE, CHIP, AVATAR, PRICE', [
      _wrap([
        AppBadge(label: l10n.badgeNew, variant: AppBadgeVariant.fresh),
        AppBadge(label: l10n.badgeHot, variant: AppBadgeVariant.hot),
        AppBadge(label: l10n.badgeFree, variant: AppBadgeVariant.free),
        AppBadge(label: l10n.badgePremium, variant: AppBadgeVariant.premium),
        AppBadge(label: l10n.aiGenerated, variant: AppBadgeVariant.ai),
        const AppBadge(label: '+10', variant: AppBadgeVariant.coin),
        const AppBadge(label: '12+'),
      ]),
      _wrap([
        AppChip(label: 'Romance', selected: true, onPressed: () {}),
        AppChip(label: 'Revenge', selected: false, onPressed: () {}),
        AppChip(label: 'Fantasy', onRemove: () {}, removeLabel: l10n.removeItem('Fantasy')),
        AppChip(label: 'ice queen', icon: AppIcons.search, onPressed: () {}),
      ]),
      _wrap(const [
        AppAvatar(name: 'Айгүл Токтосунова', size: AppAvatarSize.xl, isPremium: true),
        AppAvatar(name: 'Farid Karimov', size: AppAvatarSize.lg),
        AppAvatar(name: '王小明'),
        AppAvatar(name: 'Lena', size: AppAvatarSize.sm),
      ]),
      _wrap(const [
        AppPriceTag.coins(60),
        AppPriceTag.coins(60, compact: true),
        AppPriceTag.coins(1, isLarge: true),
        AppPriceTag.money('4,99 €'),
        AppPriceTag.free(),
      ]),
    ]);
  }
}

const _sampleSeries = AppSeriesView(
  title: 'Rank: Ashes',
  meta: '24 episodes · Fantasy',
  color: Color(0xFF3A2A24),
);

class _Posters extends StatelessWidget {
  const _Posters();

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final withBadges = AppSeriesView(
      title: 'The Contract Bride of the Northern House',
      meta: '62 episodes · Romance',
      color: const Color(0xFF24303A),
      badges: [
        AppBadge(label: l10n.badgeNew, variant: AppBadgeVariant.fresh),
        AppBadge(label: l10n.badgeFree, variant: AppBadgeVariant.free),
      ],
    );
    return _Group('POSTERS, CONTINUE WATCHING', [
      AppRail(
        title: 'Trending',
        onSeeAll: _nothing,
        children: [
          AppSeriesPoster(withBadges, width: AppComponentSizes.posterWidthMobile, onPressed: _nothing),
          const AppSeriesPoster(
            _sampleSeries,
            width: AppComponentSizes.posterWidthMobile,
            onPressed: _nothing,
          ),
          const AppSeriesPoster.ranked(_sampleSeries, rank: 1, onPressed: _nothing),
        ],
      ),
      AppRail(
        title: 'Continue watching',
        children: [
          AppContinueCard(
            series: _sampleSeries,
            position: l10n.continueLeft(4, AppFormat.clock(const Duration(seconds: 72))),
            progress: 0.4,
            onResume: _nothing,
            onMore: _nothing,
          ),
          AppContinueCard(
            series: withBadges,
            position: l10n.continueNext(5),
            nextIsLocked: true,
            nextPrice: 60,
            onResume: _nothing,
            onMore: _nothing,
          ),
        ],
      ),
      AppSeriesPoster.row(withBadges, onPressed: _nothing),
      AppSeriesPoster.hero(withBadges, onPressed: _nothing),
    ]);
  }
}

class _Episodes extends StatelessWidget {
  const _Episodes();

  static final _episodes = [
    const AppEpisodeView(
      number: 1,
      access: AppEpisodeAccess.free,
      title: 'The lowest rank',
      duration: Duration(seconds: 118),
      isWatched: true,
    ),
    const AppEpisodeView(
      number: 2,
      access: AppEpisodeAccess.unlocked,
      title: 'The broken gauge',
      duration: Duration(seconds: 124),
      progress: 0.6,
      isCurrent: true,
    ),
    const AppEpisodeView(
      number: 3,
      access: AppEpisodeAccess.locked,
      price: 60,
      title: 'What the crowd saw',
      duration: Duration(seconds: 131),
    ),
    const AppEpisodeView(number: 4, access: AppEpisodeAccess.premium, title: 'Named'),
    AppEpisodeView(
      number: 5,
      access: AppEpisodeAccess.early,
      title: 'Ashes',
      opensAt: DateTime.utc(2026, 12, 20, 12),
    ),
  ];

  @override
  Widget build(BuildContext context) => _Group('EPISODES', [
    _wrap([for (final episode in _episodes) AppEpisodeTile.number(episode, onPressed: _nothing)]),
    for (final episode in _episodes) AppEpisodeTile.row(episode, onPressed: _nothing),
  ]);
}

class _Balances extends StatefulWidget {
  const _Balances();

  @override
  State<_Balances> createState() => _BalancesState();
}

class _BalancesState extends State<_Balances> {
  int _balance = 500;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return _Group('COIN BALANCE', [
      _wrap([
        AppCoinBalance.chip(balance: _balance, onPressed: () => setState(() => _balance += 60)),
        const AppCoinBalance.chip(balance: null),
      ]),
      AppCoinBalance.header(
        balance: _balance,
        split: l10n.balanceSplit('420', '80'),
        note: l10n.balanceExpiring(
          AppFormat.of(context).coins(40),
          AppFormat.of(context).date(DateTime.utc(2026, 12, 20, 12)),
        ),
      ),
      const AppCoinBalance.header(balance: 0, debt: 30, isFrozen: true),
    ]);
  }
}

class _Store extends StatefulWidget {
  const _Store();

  @override
  State<_Store> createState() => _StoreState();
}

class _StoreState extends State<_Store> {
  String _plan = 'standard';

  @override
  Widget build(BuildContext context) => _Group('COIN PACKS, PLANS', [
    const AppCoinPackCard(coins: 100, price: '99 сом', coversShortfall: true, onBuy: _nothing),
    const AppCoinPackCard(coins: 550, price: '449 сом', offer: 'First purchase: +50 coins', onBuy: _nothing),
    for (final (id, name, price) in const [
      ('basic', 'Basic', '199 сом / month'),
      ('standard', 'Standard', '349 сом / month'),
    ])
      AppPlanCard(
        name: name,
        price: price,
        terms: 'Renews every month until you cancel. Cancel any time in the store.',
        benefits: const ['Every episode of selected series', 'Fewer ads'],
        selected: _plan == id,
        onSelected: () => setState(() => _plan = id),
      ),
    AppPremiumStatusCard(
      planName: 'Standard',
      state: AppPremiumState.grace,
      accessUntil: DateTime.utc(2026, 12, 24, 12),
      actionLabel: 'Update payment method',
      onAction: _nothing,
    ),
  ]);
}

class _Ledger extends StatelessWidget {
  const _Ledger();

  @override
  Widget build(BuildContext context) => _Group('LEDGER', [
    AppLedgerRow(
      icon: AppIcons.unlocked,
      title: 'Episode unlocked',
      note: 'Rank: Ashes · Ep 3',
      amount: -60,
      balanceAfter: 440,
      date: DateTime.utc(2026, 12, 16, 20, 14),
      reference: 'tx_7F3K',
    ),
    AppLedgerRow(
      icon: AppIcons.gift,
      title: 'Daily bonus',
      amount: 10,
      balanceAfter: 500,
      date: DateTime.utc(2026, 12, 16, 8, 2),
    ),
  ]);
}

class _Locked extends StatefulWidget {
  const _Locked();

  @override
  State<_Locked> createState() => _LockedState();
}

class _LockedState extends State<_Locked> {
  String _variant = 'coins';

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    const ad = AppAdOffer(left: 14, limit: 15, hours: 48);
    final variants = <String, AppLockedEpisodePanel>{
      'coins': _panel(
        const AppLockedView(
          kind: AppLockKind.offers,
          episodeNumber: 12,
          price: 60,
          balance: 140,
          approximatePrice: '€0.59',
          ad: ad,
          hasPlans: true,
        ),
      ),
      'too few': _panel(
        AppLockedView(
          kind: AppLockKind.offers,
          episodeNumber: 12,
          price: 60,
          balance: 40,
          ad: AppAdOffer(blockedReason: l10n.adBlockedDay),
          hasPlans: true,
        ),
        notice: l10n.lockedPriceChanged(AppFormat.of(context).coins(60)),
      ),
      'guest': _panel(
        const AppLockedView(
          kind: AppLockKind.offers,
          episodeNumber: 12,
          requiresAccount: true,
          price: 60,
          ad: ad,
        ),
      ),
      'plan': _panel(const AppLockedView(kind: AppLockKind.planOnly, episodeNumber: 12, hasPlans: true)),
      'region': _panel(const AppLockedView(kind: AppLockKind.region)),
      'loading': _panel(null),
    };
    return _Group('LOCKED EPISODE', [
      AppTabs<String>(
        variant: AppTabsVariant.underline,
        tabs: [for (final name in variants.keys) AppTab(name, name)],
        value: _variant,
        onChanged: (name) => setState(() => _variant = name),
      ),
      AppCard(child: variants[_variant]!),
    ]);
  }

  static AppLockedEpisodePanel _panel(AppLockedView? view, {String? notice}) => AppLockedEpisodePanel(
    view: view,
    notice: notice,
    onUnlock: (_) {},
    onGetCoins: (_) {},
    onWatchAd: _nothing,
    onSeePlans: _nothing,
    onSignUp: _nothing,
    onSignIn: _nothing,
    onDismiss: _nothing,
  );
}

class _Rewards extends StatelessWidget {
  const _Rewards();

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return _Group('CHECK-IN, TASKS, REWARDED AD', [
      const AppCheckInStrip(
        days: [
          AppCheckInDay(5, AppCheckInState.claimed),
          AppCheckInDay(5, AppCheckInState.missed),
          AppCheckInDay(10, AppCheckInState.today),
          AppCheckInDay(10, AppCheckInState.locked),
          AppCheckInDay(15, AppCheckInState.locked),
          AppCheckInDay(15, AppCheckInState.locked),
          AppCheckInDay(50, AppCheckInState.locked),
        ],
        onClaim: _nothing,
      ),
      const AppTaskRow(
        title: 'Watch 3 episodes',
        current: 2,
        target: 3,
        coins: 15,
        state: AppTaskState.inProgress,
        resetNote: 'Resets in 5 h',
        onGo: _nothing,
      ),
      const AppTaskRow(
        title: 'Save a series',
        current: 1,
        target: 1,
        coins: 5,
        state: AppTaskState.claimable,
        onClaim: _nothing,
      ),
      const AppTaskRow(
        title: 'Follow a series',
        current: 1,
        target: 1,
        coins: 5,
        state: AppTaskState.claimed,
      ),
      AppAdRewardButton(label: l10n.unlockWatchAd, note: l10n.unlockAdLeft('14', '15'), onPressed: _nothing),
      AppAdRewardButton(
        label: l10n.unlockWatchAd,
        blockedReason: l10n.adBlockedMinutes(12),
        onPressed: _nothing,
      ),
    ]);
  }
}

class _Account extends StatefulWidget {
  const _Account();

  @override
  State<_Account> createState() => _AccountState();
}

class _AccountState extends State<_Account> {
  int? _month;
  int? _year;

  @override
  Widget build(BuildContext context) => _Group('MERGE, BIRTH DATE, NOTIFICATIONS', [
    const AppMergePrompt(episodes: 12, favorites: 3, likes: 5, onKeep: _nothing, onStartFresh: _nothing),
    AppBirthDateFields(
      month: _month,
      year: _year,
      onChanged: (month, year) => setState(() {
        _month = month;
        _year = year;
      }),
    ),
    const AppNotificationRow(
      icon: AppIcons.bell,
      title: 'New episode',
      body: 'Episode 13 of Rank: Ashes is out.',
      time: '2 h ago',
      isUnread: true,
      onPressed: _nothing,
    ),
    const AppNotificationRow(
      icon: AppIcons.gift,
      title: 'Your bonus expires soon',
      body: '40 coins expire on 20 Dec.',
      time: 'Yesterday',
      isUnread: false,
      onPressed: _nothing,
    ),
  ]);
}

class _Feedback extends StatelessWidget {
  const _Feedback();

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return _Group('BANNER, TOAST, DIALOG, SHEET, EMPTY, SKELETON', [
      AppBanner(body: l10n.offlineBanner, variant: AppBannerVariant.warning, icon: AppIcons.offline),
      AppBanner(
        title: l10n.premiumGrace,
        body: 'Update your payment method to keep Premium.',
        variant: AppBannerVariant.premium,
        actionLabel: 'Update payment method',
        onAction: _nothing,
        onDismiss: _nothing,
      ),
      AppBanner(body: l10n.errServer, variant: AppBannerVariant.danger),
      AppBanner(body: l10n.languageSaved, variant: AppBannerVariant.success),
      _wrap([
        AppButton(
          label: 'Toast',
          onPressed: () => AppToasts.show(
            context,
            AppToast(l10n.coinsPlus(AppFormat.of(context).coins(10)), variant: AppToastVariant.reward),
          ),
        ),
        AppButton(
          label: 'Toast with action',
          onPressed: () => AppToasts.show(
            context,
            AppToast(l10n.continueRemove, actionLabel: l10n.actionUndo, onAction: _nothing),
          ),
        ),
        AppButton(
          label: 'Dialog',
          onPressed: () => showAppConfirm(
            context,
            AppConfirm(title: l10n.mergeTitle, body: l10n.offlineBanner, confirmLabel: l10n.mergeKeep),
          ),
        ),
        AppButton(
          label: 'Sheet',
          onPressed: () => showAppSheet<void>(
            context,
            title: l10n.playerAudio,
            isOverVideo: true,
            builder: (context) => AppLanguagePicker(
              value: 'ru',
              onChanged: (_) => Navigator.pop(context),
              options: const [
                AppLanguageOption(code: 'ru', endonym: 'Русский'),
                AppLanguageOption(code: 'ky', endonym: 'Кыргызча'),
              ],
            ),
          ),
        ),
      ]),
      AppToastView(
        AppToast(l10n.coinsPlus(AppFormat.of(context).coins(10)), variant: AppToastVariant.reward),
      ),
      AppEmptyState(
        icon: AppIcons.alert,
        title: l10n.errorPageTitle,
        body: l10n.errorPageBody,
        reference: l10n.errorReference('01JF3K7Q2M'),
        action: AppButton.primary(label: l10n.actionRetry, onPressed: _nothing),
      ),
      const Row(
        spacing: AppSpacing.s3,
        children: [
          SizedBox(width: 112, child: AppSkeleton(shape: AppSkeletonShape.poster)),
          Expanded(
            child: Column(
              spacing: AppSpacing.s2,
              children: [
                AppSkeleton(),
                AppSkeleton(),
                AppSkeleton(shape: AppSkeletonShape.row),
              ],
            ),
          ),
        ],
      ),
      const _Group('SPINNER', [AppSpinner()]),
    ]);
  }
}

class _Type extends StatelessWidget {
  const _Type();

  @override
  Widget build(BuildContext context) {
    final styles = context.text;
    return _Group('TYPE SCALE', [
      for (final (name, style) in [
        ('display-lg', styles.displayLg),
        ('display-md', styles.displayMd),
        ('headline-lg', styles.headlineLg),
        ('title-lg', styles.titleLg),
        ('title-md', styles.titleMd),
        ('title-sm', styles.titleSm),
        ('body-lg', styles.bodyLg),
        ('body-md', styles.bodyMd),
        ('label-lg', styles.labelLg),
        ('caption', styles.caption),
        ('numeric-lg 0123', styles.numericLg),
        ('mono-md', styles.monoMd),
        ('Oʻzbekcha Қазақша Кыргызча Ёё ӨөҮүҢң', styles.titleMd),
      ])
        Text(name, style: style.copyWith(color: context.tokens.textPrimary)),
    ]);
  }
}
