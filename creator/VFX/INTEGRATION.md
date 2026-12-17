# 雁津关 · 主角刀气、震域与预警

MUT-269 · v0.1.0，基于 MUT-257 的 `65eb04b`。本模块只消费表现数据。伤害、目标、打断、技能冷却和延迟仍由 `CourtyardBattle` 结算。

## MUT-271 接入

在 `ActorStage.update` 复用同一个 `DrawFrame`。在大厅提前返回之前覆盖本帧字段。沿用现有 `hero.play(action)`、骨骼采样、倒地目标回收、守将和预警代码。

```ts
// action 是 heroMotion(b) 或大厅 Rest，类型为 Motion。
f.skills = hall ? undefined : b.effects;
f.chargeAt = hall ? null : b.chargeAt;
f.hero!.skillPose = !!action.skillPose;
f.onShockImpact = hall ? undefined : this.onShockImpact; // 可选，见下文
f.crescent = null;
```

移除旧的 `cut.kind === 'crescent'` 分支和 266 ms 截断，保留同一个循环中的 `cut.contacts` 倒地收集。传入采样后的真实 `clip` 和 `elapsedMs`。抽样主动作时，`skillPose` 只禁止复用 Three_Beats 的普通连击拖尾。回锋、余震和其他延迟段不重启动作。单独传 `crescent` 的旧接口仍可用，任何已定义的 `skills` 数组（包括空数组）都优先于它。

在 `CourtyardEntry` 建立战斗画布后调用一次 `Object.assign(this.paint, {worldSkills:true})`。也可在完整接线后的 `CanvasPainting` 上声明 `readonly worldSkills = true`。只在上述事件通道生效时启用。原有 `worldVfx` 负责普攻、弦月和全部危险区，新增 `worldSkills` 只去掉其余技能的 2D 重绘。蓄力进度、斩印、受击接触点和屏边文字仍保留。未接线时画布保留完整回退，包括震域空放及关墨轮廓。

| 输入 | 单位与约定 |
| --- | --- |
| `ms`, `skills[].at`, `chargeAt` | 暂停时不前进的战斗毫秒钟。蓄力开始可为 0，取消时传 null。每帧传当前数组引用，战斗会替换数组 |
| `kind`, `pos`, `angle` | 起点是施放时的世界 X/Z 米。角度为 atan2(z,x) 弧度。斩杀的 pos 是目标，from 是突进前的位置 |
| `radius`, `degrees`, `amount` | 弦月与回锋半径 3.6 或 4.32 m、140°。震域 5 m，余震取事件的 5 或 7 m，蓄斩 2.8 m。裂地和刃气的 radius 为长度 6.5 或 5 m，amount 为半宽 0.8 或 0.65 m |
| `beat`, `contacts`, `hold` | 普攻序号从 0 起，第三刀按接触点撒朱金。空 contacts 也会播放技能。hold 是弦月或回锋命中时的停留毫秒数 |
| `onShockImpact(at, freezeMs, shakeMetres)` | 震域聚墨 112 ms 后首次跨帧触发，给出战斗时间、建议视觉停顿 32 ms 与震幅 0.085 m。函数在 render 中调用，缓存请求供下一帧消费。去重以施放时间为键，换局调用 vfx.reset() |

回锋和余震的延迟由卡牌事件提供。不要根据第一击自行计时补发。震屏回调可选，使用绑定好上下文的固定函数。可按减弱特效设置及预警状态忽略震屏，避免和旧命中震屏叠加。视觉停顿只冻结表现采样，不重复推进战斗、播放音效或扣血。

## 深度与预算

- 角色正常写深度。WARNING 和 UNDER 保持世界坐标，投影后只将 z 设为 w，深度测试 less_equal，关闭深度写入。正交使用 orthoHeight，透视按视深和纵向 FOV 换算笔宽。碰撞边界取笔触中心，双轨不跟随受击后的目标移动。
- 3D 背景若在同一深度缓冲中写入地坪，远面预警将被挡住。背景相机先绘制，战斗相机保留颜色、清深度，再画不透明角色和合批特效。另一种兼容方式是地坪仅写颜色。不得关闭预警深度测试。换入 MUT-270 后重跑八种形状和镜头旋转测试。
- 技能和预警都写原有 28,672 顶点缓冲。按预警数量预留尾部空间，优先保留危险区。高、中档合计至多 3 次绘制，低档 2 次，关墨 1 次。WebGL 1 请求高或中时实际为低。沿用现有四个 technique、预热和释放流程。
- 公开源码只含 RigData 的声明。沿用获授权的 Creator 工程同步流程，勿把私有采样或模型纳入 Git。

## 复测

在源码根目录安装锁定依赖后运行以下命令。专项测试可单独执行。缺省使用两点直刃夹具，可设置 YJ_RIG 指向获授权工程中的 `assets/VFX/RigData.ts` 再执行一次。

```sh
npm run check
npm test
node --test creator/VFX/.checks/skills.test.mjs
```

Creator 实拍按父任务的 `tools/integrate.py`、两端构建及 `tools/package-stage.py` 流程生成。使用打包后的 Web 目录，保留 `ENABLE_WEBGL_ANTIALIAS=false` 与原深度配置。执行 `tools/creator-check.mjs` 的 warnings、trace 和 gl1 模式。单个形状有无人物、无预警、强制穿透和正常绘制四次读回，按原 QA 阈值检查。启用多重采样的编辑器直出包会在轮廓边缘混合部分覆盖的样本，应另用实色遮罩核查。
