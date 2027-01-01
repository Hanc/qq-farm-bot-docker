import type { NotificationTypes } from '../config/notification-types';
import type { RanchAutomationConfig } from '../config/ranch-automation';
export {};
export type PlantingStrategy =
  | 'preferred'
  | 'level'
  | 'max_exp'
  | 'max_fert_exp'
  | 'max_profit'
  | 'max_fert_profit'
  | 'bag_priority';

export type BagSeedFallbackStrategy = Exclude<PlantingStrategy, 'bag_priority'>;

export type FertilizerMode = 'both' | 'normal' | 'organic' | 'smart' | 'none' | 'normal_ripen' | 'organic_ripen';

export type FertilizerLandType = 'blue-crystal' | 'purple-gold' | 'gold' | 'black' | 'red' | 'normal';

export interface AutomationConfig extends RanchAutomationConfig {
  farm: boolean;
  farm_harvest_tiangong: boolean;
  farm_care: boolean;
  farm_push: boolean;
  land_upgrade: boolean;
  friend: boolean;
  friend_auto_accept: boolean;
  friend_help_exp_limit: boolean;
  friend_steal: boolean;
  friend_help: boolean;
  friend_bad: boolean;
  friend_help_protect_dog_ignore_exp_limit: boolean;
  task: boolean;
  fertilizer_gift: boolean;
  fertilizer_buy_organic: boolean;
  fertilizer_buy_normal: boolean;
  mystery_shop_auto_buy: boolean;
  mystery_shop_allow_gold: boolean;
  mystery_shop_allow_coupon: boolean;
  mystery_shop_allow_gold_bean: boolean;
  mystery_shop_allow_diamond: boolean;
  mystery_shop_arrival_notify: boolean;
  mystery_shop_purchase_notify: boolean;
  sell: boolean;
  fertilizer: FertilizerMode;
  fertilizer_multi_season: boolean;
  fertilizer_land_types: FertilizerLandType[];
  fertilizer_smart_seconds: number;
  skip_own_weed_bug: boolean;
  show_manual_fertilizer: boolean;
  // 以薯换福：领种子 / 分享 / 自动按好友收购价卖薯，数值项控制比价频率与分摊风险。
  yishu_claim_seed: boolean;
  yishu_share: boolean;
  yishu_auto_sell: boolean;
  /** 小铺收购提成（好友把蜜薯卖进你的铺子产生）到账后自动领。 */
  yishu_claim_commission: boolean;
  /** 好友铺子当天都收满时，把剩下的卖给自己铺子（不浪费已收获的蜜薯）。 */
  yishu_sell_fallback_own: boolean;
  /** 每次比价扫描的好友数量上限，好友越多单轮读请求越多。 */
  yishu_scan_friend_limit: number;
  /** 两次比价之间的最小间隔（分钟），间隔内复用上一轮结果。 */
  yishu_scan_interval_minutes: number;
  /** 背包蜜薯达到该数量才进入比价卖薯。 */
  yishu_sell_min_count: number;
  /**
   * 到点之后才开始卖薯（"HH:MM"，空串 = 不限）。
   * 不做精准卡点：过了这个时刻，之后每一轮自动任务（10 分钟）都会按原逻辑卖。
   * 卖太早好友还没暴击、价格排后面；卖太晚高价铺子的额度又可能被别人吃满。
   */
  yishu_sell_after_time: string;
  yishu_daily_time?: string;
  // 川蜀纪行 · 宠物旅行：限时活动的写动作统一挂主开关，活动结束后由
  // travel-activity-window 归一化为关闭，历史配置不会再次拉起定时任务。
  /** 宠物旅行自动化主开关；关闭时所有旅行写动作都不排程。 */
  travel_auto_enabled: boolean;
  travel_auto_claim_letter: boolean;
  travel_auto_claim_settle: boolean;
  travel_auto_claim_pass: boolean;
  travel_auto_start_trip: boolean;
  travel_auto_buy_food: boolean;
  /** 库存为 0 时允许用来买食物的货币：默认只开金币。 */
  travel_auto_buy_allow_gold: boolean;
  travel_auto_buy_allow_coupon: boolean;
  travel_auto_buy_allow_diamond: boolean;
  travel_auto_guard_swap: boolean;
  /** 活动期间自动优先种植背包里的进行中活动种子（如黑布林/红薯等），剩余空地仍按原最优策略补种 */
  prioritize_activity_seeds: boolean;
  /** 琼酿换万金：每日自动领取黑布林种子 */
  qingmei_auto_claim_seed: boolean;
  /** 琼酿换万金：自动酿造并分享出售 */
  qingmei_auto_brew_sell: boolean;
  /** 琼酿换万金：自动用点券购买特惠商城的每日限购黑布林礼包（默认关闭） */
  qingmei_auto_buy_coupon: boolean;
  /** 琼酿换万金：自动用钻石购买特惠商城的永久限购黑布林礼包（默认关闭） */
  qingmei_auto_buy_diamond: boolean;
  /** 雪乡围炉：自动用免费祈愿券祈愿并领取有福同享奖励（不花钻石，不花星尘） */
  winter_wish_auto: boolean;
  /** QQ 餐厅日常自动化：总开关默认关闭 */
  restaurant_auto_enabled: boolean;
  restaurant_auto_task: boolean;
  restaurant_auto_activity_claim: boolean;
  restaurant_auto_mall_free: boolean;
  restaurant_auto_mall_daily_welfare: boolean;
  restaurant_auto_mall_opening_share: boolean;
  restaurant_auto_clean_trash: boolean;
  restaurant_auto_clean_social_items: boolean;
  restaurant_auto_use_items: boolean;
  restaurant_auto_use_decor: boolean;
  restaurant_auto_buy_takeout: boolean;
  restaurant_auto_buy_takeout_count: number;
  restaurant_auto_study: boolean;
  restaurant_auto_recall_study: boolean;
  restaurant_auto_research_recipe: boolean;
  restaurant_auto_select_dish: boolean;
  restaurant_auto_hire: boolean;
  restaurant_auto_restock: boolean;
  restaurant_auto_claim_reward: boolean;
  restaurant_auto_patrol: boolean;
  restaurant_auto_mooch: boolean;
  restaurant_auto_place_items: boolean;
  restaurant_auto_buy_takeout_voucher: boolean;
  restaurant_auto_buy_takeout_voucher_count: number;
  restaurant_auto_buy_takeout_diamond: boolean;
  restaurant_auto_buy_takeout_diamond_count: number;
  restaurant_auto_buy_takeout_limited_voucher: boolean;
  restaurant_auto_buy_takeout_limited_diamond: boolean;
  restaurant_auto_buy_takeout_limited_diamond_count: number;
  restaurant_interval_minutes: number;
  restaurant_coin_reserve: number;
  restaurant_daily_coin_limit: number;
  restaurant_hire_hours: number;
  restaurant_hire_limit: number;
  restaurant_hire_roles: number[];
  restaurant_friend_gids: string[];
  restaurant_friend_blacklist: string[];
  restaurant_quiet_enabled: boolean;
  restaurant_quiet_start: string;
  restaurant_quiet_end: string;
  restaurant_study_limit: number;
  restaurant_restock_threshold: number;
  restaurant_restock_count: number;
  restaurant_dish_strategy: 'level' | 'exp' | 'profit' | 'preferred';
  restaurant_main_dish: number;
  restaurant_side_dish: number;
  restaurant_fallback_strategy: 'none' | 'level' | 'exp' | 'profit';
  restaurant_inventory_first: boolean;
  restaurant_allow_stock_loss: boolean;
  restaurant_decor_budget: number;
  restaurant_auto_reveal_hint: boolean;
}

export interface IntervalConfig {
  farm: number;
  farmMin: number;
  farmMax: number;
  friendMin: number;
  friendMax: number;
  helpMin: number;
  helpMax: number;
  stealMin: number;
  stealMax: number;
  [key: string]: number;
}

export interface QuietHoursConfig {
  enabled: boolean;
  start: string;
  end: string;
  continueFarm: boolean;
}

export interface AccountConfig {
  automation: AutomationConfig;
  plantingStrategy: PlantingStrategy;
  preferredSeedId: number;
  intervals: IntervalConfig;
  friendQuietHours: QuietHoursConfig;
  knownFriendGids: number[];
  knownFriendGidSyncCooldownSec: number;
  friendsListCacheTtlSec: number;
  friendBlacklist: number[];
  ranchFriendBlacklist: number[];
  plantBlacklist: number[];
  stealDelaySeconds: number;
  plantOrderRandom: boolean;
  plantDelaySeconds: number;
  fertilizerBuyOrganicCount: number;
  fertilizerBuyOrganicThresholdHours: number;
  fertilizerBuyNormalCount: number;
  fertilizerBuyNormalThresholdHours: number;
  fertilizerBuyCheckIntervalMinutes: number;
  /** 每天检查邮箱奖励的时间（0-23 点，默认 10 点）；到点后每天只触发一次。 */
  emailClaimHour: number;
  bagSeedPriority: number[];
  /** 是否为明确排在前面的多格背包种子保留尚未连成布局的空地。 */
  bagSeedMultiLandReservationEnabled: boolean;
  /** seedId -> 允许种植的土地类型。缺 key 视为不限制。 */
  bagSeedLandTypes: Record<string, FertilizerLandType[]>;
  bagSeedFallbackStrategy: BagSeedFallbackStrategy;
  autoAcceptFriendMinLevel: number;
  autoAcceptRequireOwnLevel: boolean;
  autoAcceptHarvestStealEnabled: boolean;
  autoAcceptHarvestStealHarvest: number;
  autoAcceptHarvestStealSteal: number;
}

export interface OfflineReminderChannel {
  channel: string;
  enabled: boolean;
  endpoint: string;
  token: string;
  secret: string;
}

export interface OfflineReminder {
  notificationTypes: NotificationTypes;
  channels: OfflineReminderChannel[];
  channel: string;
  endpoint: string;
  token: string;
  secret: string;
  title: string;
  msg: string;
  offlineDeleteSec: number;
}

export interface UIConfig {
  theme: 'light' | 'dark';
}

export interface LoginSettings {
  wechatQrLogin: boolean;
  qqQrLogin: boolean;
  napCatEndpoint: string;
  napCatSignature: string;
}

export interface DeviceInfo {
  os: string;
  clientVersion: string;
  sysSoftware: string;
  network: string;
  memory: string;
  deviceId: string;
  userAgent: string;
}

export interface SystemConfig {
  serverUrl: string;
  clientVersion: string;
  clientVersionUpdatedAt?: number;
  wxClientVersion: string;
  wxClientVersionUpdatedAt?: number;
  platform: string;
  os: string;
  timeZone: string;
  deviceInfo: DeviceInfo;
}

export interface GlobalConfig {
  accountConfigs: Record<string, AccountConfig>;
  defaultAccountConfig: AccountConfig;
  ui: UIConfig;
  loginSettings: LoginSettings;
  offlineReminder: OfflineReminder;
  systemConfig: SystemConfig | null;
}
