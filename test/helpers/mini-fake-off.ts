import { mock } from "bun:test";

// 小程序审核模式是 site.config 构建期开关；zz-late 集成测默认走真实数据路径，个别用例再按需打开
export const miniFakeState = { enabled: false, commentsEnabled: true };

mock.module("#server/utils/mini-fake-data", () => ({
  isMiniFakeDataEnabled: () => miniFakeState.enabled,
  miniCommentsEnabled: () => miniFakeState.commentsEnabled,
}));
