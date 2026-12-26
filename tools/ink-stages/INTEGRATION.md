# 山河卷五关背景接入指南 · MUT-270 v1.0.0

> 这份记录对应最初的画卷版本。v0.11.0-rc.2 的战斗集成与三维模型导出请使用 [MUT-308](../../docs/MUT-308.md)。

适用 Cocos Creator 3.8.7、MUT-257 v0.10.0-rc.1 与山河卷 v2.2.0。此分支只提供背景模块、构建工具与独立验收场景。合入分支后，原战斗入口仍然保持原样。下文的入口替换由 Stage 2 在集成分支完成。

## 快速查看

在授权的预览包内运行 `Web/Play.cmd`（Node 24）。数字键 1–5 切换五景，R 右转 45°，Q 循环高、中、低、关。触屏左半区转镜，右半区换景。画面按 9∶16 居中，宽屏两侧不属于相机视口。示例使用静态站位的一名主角和五名士兵，天气时钟单独运行。主角缩放 0.692 只在预览脚本中设置。战斗和特效沿用 rc.1 的样本，实际角色比例、转镜按钮和新版预警由总装提供。

## 安装资源

1. 将 PR 的代码合入集成分支。保持私有 Creator 工程在仓库外。按原流程用 `python tools/integrate.py $project` 同步已有私有工程。它会将 `creator/InkStageRenderer.ts` 同步到 `assets/Courtyard` 并转换导入路径。工程需含已有角色与私有 RigData，保留 `mob` 压缩预设。
2. 直接把模块包的 `Module/assets/InkStages` 和同级 `InkStages.meta` 复制到工程的 `assets` 下，保持原 UUID。也可用下方命令从验收 ZIP 重烘。两者择一。勿把输出的 PNG、BIN、私有样本或截图写入公开仓库。
3. 保持 `mountains` 为独立本地 Asset Bundle。不要从主场景拖入材质、贴图或模型引用。正式整合使用原战斗场景，无需运行 `preview.py`。

```powershell
# 从仓库根目录运行。$project 指向私有工程，$sourceZip 指向 v2.2.0 Creator ZIP
python tools/ink-stages/bake.py $sourceZip $project
```

重烘检查五份 GLB 的 SHA-256。原网格按构件分组、焊接、量化为每顶点 7 字节的位置与墨值，索引为 uint16。地表与折叠画卷取自同关原图集的不同 UV 区域，共用一张灰度 RGBA 纹理。源模型、原内嵌 JPEG 与完整原画均不进入微信包。详见 [资源基线](MODLOG.md)。

## 战斗入口的调用顺序

先移除旧的 `landscape`、`groundArt`、两层背景画布与 `washCamera`，包括它们的初始化、定时绘制、视口同步和销毁逻辑。保留 HUD、屏边提示、战斗相机、角色和 VFX。背景独占原 WASH 层 `1 << 12`，VFX 层 `1 << 18` 维持原值。一个战斗相机只配一个实例。

```ts
import { InkStageRenderer } from './InkStageRenderer';

// 在入口类中声明
private landscape!: InkStageRenderer;

// 初始化战斗相机后。竖直 FOV、9∶16 视口、透视投影，优先级建议为 0
this.landscape = new InkStageRenderer(this.battleCamera);

// 放进原切关 Loading 的 try / catch，沿用重试和关卡序号校验
const b = this.run.battle;
await this.landscape.prepare(b.stage);
await this.stage.prepare(b, hall);

// 每帧先更新战斗相机位置和 lookAt，再同步背景
this.landscape.setQuality(this.run.ink === 'mid' ? 'medium' : this.run.ink,
  this.run.reducedEffects || this.lowDevice || this.memoryPressure);
this.landscape.update(this.run.battle);

// 仅在背景完全隐藏、希望释放当前关时调用，再显示前重新 prepare
this.landscape.release();

// 入口 onDestroy，先于战斗相机销毁
this.landscape?.dispose();
```

- `prepare(stage)` 读取 `game/waves.ts` 的 `stage.model`、`bounds`、`obstacles` 和 `start`。请传实际战役或无尽关卡对象，不再维护一份索引表。大厅可沿用当前关卡，无战斗对象时可传 `CAMPAIGN[0]`。预加载完成才换景，加载失败时由宿主处理重试。连续切关只接受最后一个请求。
- `update({ms, player, enemies})` 接受战斗的毫秒时钟、世界坐标及存活单位的位置、生命值。它已调用 `follow(ms)`。45° 按钮、缓动与缩放由战斗相机控制，背景读取实际相机姿态。暂停转镜也要在姿态更新之后同步。冻结天气时传同一个 `ms`，只需调整镜头时可单独调用 `follow(ms)`。
- `setQuality('high' | 'medium' | 'low' | 'off', reduced)` 同步档位。飞瀑高、中档每帧最多 160 / 54 道雨丝，并有扩散水纹和简化的角色墨影。低、关、减弱特效和 WebGL 1 都只保留接触影。`quality` 返回实际档。内存告警先降档，避免在可见时释放。
- `release()` 使未完成请求失效，卸载网格和当前纹理，保留共享材质、流缓冲和包。`dispose()` 最终销毁节点、材质、特效和包，并恢复相机清屏和图层。不要在切关时并行调用 `releaseAll`。
- 地表位于 Y=0，向场外延伸到 ±110 m 防止转镜露底。行走边界和碰撞仍由战斗逻辑控制。旗座和灯座取障碍盒中心，近景竹石沿边布置，远岸和弧形画卷随视线移动并保留视差。远景不会参与碰撞。卷轴底沿按地面射线求交，适配 38°–48° 俯角、42°–44° 竖直 FOV。
- 背景相机优先级为战斗相机减一，同步视口和渲染目标。地表与实景写深度，雨、波纹和墨影合成一次透明绘制。战斗相机保留底色并以 `DEPTH_ONLY` 清深度，避免 rc.1 位于远裁面的预警被地表挡住。角色自身深度测试保持开启。新版特效合入后须复测所有预警形状。

## 构建与分包

在仓库根目录执行。依赖 Python 3.12、NumPy、Pillow 10+、Node 24 和 Creator 3.8.7。`$editor` 为 Creator 可执行文件，`$out` 为尚不存在的输出目录，必须位于仓库和私有工程外。使用无正式 AppID、无广告 ID 的游客环境。先做两次常规构建，最后以本模块的 `pack.py` 代替直接调用 `package-stage.py`。

```powershell
& "$project/pipeline/build.ps1" -Editor $editor -Project $project -Config courtyard-build.json -Log web.log
& "$project/pipeline/build.ps1" -Editor $editor -Project $project -Config wechat-build.json -Log wechat.log
python tools/ink-stages/pack.py $project $out --high-performance
```

`pack.py` 在临时副本上运行原角色打包器，保留原 13 组贴图和角色校验。请保留 `ink0`–`ink5`，这些包存放角色资源。工具随后将 `assets/mountains/native/` 注册为第 13 个普通分包，保留 config、index 和 import 在主包。微信配对模式 `GameGlobal.yanjin.paired` 先请求 `wx.loadSubpackage`，再 `assetManager.loadBundle('mountains')`。首次下载包含五关，运行时按关取得图集和网格。Web 直接加载本地 bundle。

原打包器的 27 MB 检查仍作用于角色和基础工程。新增阶段再次校验主包及单包 ≤ 4,000,000 B、总计 ≤ 30,000,000 B、背景分包 ≤ 2,800,000 B。独立预览额外检查对 rc.1 的整体净增 ≤ 2,800,000 B。总装需重新检查 `ink-budget.json` 与 `size-report.json`，特别注意其他并行改动对余量的影响。

## 本版微信目录实测

单位为字节，按目录逐文件求和。`ink-budget.json` 的每关条目含两个 UUID，可追到对应 native 文件。

| 关卡 | 几何 | ASTC | RGBA8 PNG | 小计 | ASTC 软件解码 PSNR (dB) |
| --- | ---: | ---: | ---: | ---: | ---: |
| 01 松江古渡 | 114,724 | 204,816 | 172,177 | 491,717 | 36.66 |
| 02 水镇双营 | 145,138 | 204,816 | 188,170 | 538,124 | 35.54 |
| 03 竹海幽径 | 43,454 | 204,816 | 192,038 | 440,308 | 36.10 |
| 04 飞瀑寒潭 | 113,328 | 204,816 | 170,904 | 489,048 | 37.18 |
| 05 双雁雄关 | 250,166 | 204,816 | 144,835 | 599,817 | 40.50 |

五关净资源 2,559,014 B，加分包入口 14 B 后为 2,559,028 B。独立预览主包 2,699,333 B，较基线增加 42,353 B。总计 28,961,690 B，较 26,360,309 B 增加 **2,601,381 B**。距 30 MB 还余 1,038,310 B，超出父单 27 MB 软目标 1,961,690 B。此处按十进制计算，未计入其他并行分支的改动。

五份 ASTC 均为 8×8、640×1280，配对 416×832 的 40 级灰阶 RGBA8 PNG。已校验 `7@96_0`、ASTC 头及长度、PNG IHDR、Alpha 和逐像素回读。ASTC 软件解码的 Alpha 均为 255。目录内资源共 18 对，另有两张启动 PNG，全部 PNG 均为 RGBA8，无裸 JPG、GLB 或 WASM。

## 独立复验

取干净的 rc.1 私有工程副本，安装上述背景资源后执行以下步骤。`preview.py` 额外生成独立场景、脚本和两份配置，保留原战斗场景。不要把预览脚本同步进正式工程。`$pw` 指向外置 playwright-core 1.62.1 的 index.mjs，使用本机 Chrome。`$proof` 为证据输出目录，`$book` 含 v2.2.0 原版两张全景 PNG。

```powershell
npm ci
npm run check
npm test
python tools/ink-stages/preview.py $project
& "$project/pipeline/build.ps1" -Editor $editor -Project $project -Config courtyard-preview.json -Log web.log
& "$project/pipeline/build.ps1" -Editor $editor -Project $project -Config wechat-preview.json -Log wechat.log
python tools/ink-stages/pack.py $project $out --high-performance
node tools/ink-stages/check.mjs "$out/Web" $pw "$proof/web" both
node tools/ink-stages/check.mjs "$out/Web" $pw "$proof/paired" both "$out/WeChat"
python tools/ink-stages/verify_astc.py "$((Split-Path $editor))/resources/tools/astc-encoder/astcenc.exe" "$project/assets/InkStages" $out "$proof/astc.json"
python tools/ink-stages/compare.py $book "$proof/web" "$proof/plates" C:/Windows/Fonts
```

- `plates/01-compare.png` 与 `02-turn.png` 对照五景和转镜。`stage-04.png` 单独核对飞瀑原画。主实拍俯角 43°、竖直 FOV 43°、镜距 22 m、前视 2.65 m。
- `web/gl1.json`、`web/gl2.json` 记录实际 GL 编译、链接和 drawElements。五关在 0°、45° 均为 2 次背景绘制，含接触影。六人参考帧全场 WebGL 1 为 11 次、WebGL 2 为 12 次。两个着色程序均链接成功，GL 错误码为 0。强制屏蔽 WebGL 2 时允许引擎给出 16405 回退提示。桌面 25 个接触点、60 帧的背景 update CPU 耗时 P95 约 0.1 ms，计时粒度约 0.1 ms，未含 GPU。
- `paired/gl1.json` 与 `paired/gl2.json` 以浏览器模拟微信分包回调，实际读取最终微信目录的背景包。每条路径检查五关、四角、八个朝向，共 160 帧，四条路径合计 640 帧。隐去演员后将清屏改为洋红，逐像素检查 RGB 通道差，未见露底或彩色污染。另测 1–20 关和无尽 21–26、四档、释放重载、切关竞争和销毁。
- `qa.json` 为基线回归，78 项单测、战役、UI 与本地包体通过。此预览未覆盖合并后的动画、全形状预警、低端机帧时、真机 ASTC 和微信开发者工具上传体积。以上项目留给总装复验。
