export {};
export interface Account {
  id: string;
  name: string;
  code: string;
  platform: string;
  uin: string;
  qq: string;
  avatar: string;
  nick?: string;
  createdAt: number;
  updatedAt: number;
  /**
   * 会话代号：账号每次真正连上游戏服并拿到游戏 GID 时刷新。
   *
   * 收获关联（账号联动）用它做跨重启隔离：主进程转发联动消息时带上两端账号
   * 当时的 generation，接收方比对本地最新的 generation —— 账号重启或换号之后，
   * 上一代会话里排队的迟到消息立刻作废，不会继续驱动偷菜。
   */
  sessionGeneration?: string;
  /**
   * 游戏 GID（服务端分配的身份）。
   *
   * 只在登录成功后从实时会话读取并落盘，用于：
   *   - 收获关联里判定「这条联动消息确实来自当前本人」；
   *   - 账号身份变化时解除收获关联（换了账号 = 换了人）。
   */
  gid?: string;
}

export interface AccountsData {
  accounts: Account[];
  nextId: number;
}
