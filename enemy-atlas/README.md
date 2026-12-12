# 雁津关 · 山河卷敌将图鉴

v1.1.0　|　Cocos Creator 3.8.7　|　MUT-197

**直接下载本目录的 [EnemyAtlas.html](EnemyAtlas.html)，保存后用 Chrome 或 Edge 打开。** 页面内含模型生成器、WebGL 绘制代码和界面，无需联网或启动首关。浏览器需启用 WebGL。GitHub 代码页只显示源文件。

## 三分钟检查

1. 从双生骨将开始。近景拖动转镜，切到「预警」，点 1.10 和 1.40 秒，先看长旗落击，再看短旗举刃。脚下短墨线标出主攻者。点播放或重演继续。
2. 切到关弩校尉。将速度切到 0.25×，在「半血前」「半血后」分别点 1.00 秒。两条线之间始终有路，左右先后相反。切换弓手后只应有一条断线。
3. 选雁津守将，播放中点「半血后」见当前招式收完再展披风。暂停时切换可直接看第二阶段。点 2.20 秒观察横扫落地和双线起势，再点 3.20 和 3.65 秒核对落点。
4. 切换「灰阶」「暗底」，用 45° 转镜检查黑白双边。近景只看动作，切回「预警」才显示地面范围。「同尺」固定正交镜头，横线相隔 1 米，右侧列出前版四人的参考身高。建议横屏对照。
5. 速度键在 1×、0.5×、0.25× 之间循环。拖时间条或按左右键以 0.05 秒检查动作。1–5 选角，V 换视图，0 或 S 同尺，空格播放或暂停，R 重演，H 切换校尉或守将血线。切换人物从新时间轴开始，清除等待中的换势。

## Creator 入口

Creator 3.8.7 单独导入 `enemy-atlas`，打开 `assets/EnemyAtlas.scene` 后按运行。模型在运行时生成，编辑器静态画布只含入口节点。选 Web Mobile，启动场景选 EnemyAtlas，或从项目根目录用 Creator 命令行传入 `--project <图鉴目录> --build "configPath=<图鉴目录>/atlas-build.json"`。无需导入旧场景、纹理、模型或脚本。

Creator 默认看预警。下方两排文字可以点按，支持换角、看近景、同尺、暂停、切血线和 45° 转镜。桌面先点画布再使用上述键盘键位。灰阶、暗底、倍速、滚轮缩放、时间条与动作时点按钮在单文件预览中。两个入口共用模型、预警几何、镜头及动作轴，单文件额外绘制纸纹和远山。

## 动作时点

单位为秒。动作开始即亮预警，落击强调保留 0.125 秒，与收招或下一段共用时间。两道箭线独占两个名额，第一道先实化。计时与关卡生成逻辑分离。

| 首见 | 模型 | 起手至收招结束 |
| --- | --- | --- |
| 06 | 弓手 | 0 瞄准，1.10 单线落地，2.30 收完 |
| 07 | 盾卫 | 0 举盾，0.30 锁向，0.90 前压，1.90 收完。正面 120° 扇面为防护示意 |
| 10 | 关弩校尉 | 0 亮双线，1.00 左、1.45 右，3.05 收完。低于半血后先右后左 |
| 15 | 双生骨将 | 长旗 0 起、1.10 扫、2.60 收完。短旗 1.40 起、2.50 扫、4.00 收完。下一轮长旗重新起手 |
| 20 | 守将上半场 | 0 起、1.20 扫、2.60 收完并亮双线，3.60 与 4.05 落地，5.45 收完 |
| 20 | 守将 480 血及以下 | 当前招式收完后重新计时。0–1.00 展披风，1.00 起，2.20 横扫接双线，3.20 与 3.65 落地，5.45 收完。此后循环从 1.00 开始 |

依据 [山河卷定稿](../docs/design/v1.1.0/yanjin-pass.md) 第 3、6–7、10–12 页。双线净缝 2.2 米、守将半径 4 米为定稿值。双将横扫半径暂沿用第五关骨将 3.6 米。单线可视宽度 0.64 米，盾卫前移 1.06 米，均为图鉴示意。模型标尺和网格数据见 [MODLOG.md](MODLOG.md)。

## 复用角色与预警

复制 `assets/Atlas` 及 `assets/Atlas.meta` 到目标工程的 assets 下，保留配套 .meta。若在本地用旧工程对照，先解压 v2.2.0 到新目录，再复制上述目录和 `EnemyAtlas.scene` 及其 .meta 到副本，不覆盖原场景。打开两边的同尺视图查对。图鉴无需读取旧文件。

以下代码用于目标工程自建组件。host 是新建的独立角色节点，根节点缩放为 1。生产场景可复用模型定义，按实际战斗计时向每个角色采样。只有预览用到 AtlasView 组件。

```ts
import { Node } from 'cc'
import { carve } from './Atlas/Actor'
import { InkRenderer } from './Atlas/AtlasView'
import { page, activeCue } from './Atlas/Score'
import { warn } from './Atlas/Stage'
import { pose } from './Atlas/Ink'

export function captain(host: Node) {
  const actor = carve('captain')
  const renderer = new InkRenderer(host)
  const clip = page(2, false)
  return {
    update(elapsed: number) {
      const t = elapsed % clip.duration
      const parts = actor.sample({ t, cue: activeCue(clip, actor.role, t) })
      for (const c of clip.cues) warn(c, t, pose(), parts)
      renderer.show(parts)
    },
    dispose() { renderer.dispose() },
  }
}
```

- `page(0…4, low)` 按上表顺序取时间表。角色键依次为 `bow`、`shield`、`captain`、`long`、`short`、`lord`。双将共享同一个时间轴，分别筛选自己的 cue。守将展披风传入 `open: smooth(t)`，循环阶段保持 1。
- `warn(c,t,base,out)` 将局部预警追加到数组，base 与角色使用同一坐标空间。示例中校尉站定，面朝局部 +Z。战斗接入时由战斗方保存锁向时的世界姿态，移动人物或转镜时勿移动已锁定轨迹。双线的两次落点用 `lanes(c)` 读，单次动作取 `c.hit`，按上帧与本帧跨越的时点各派发一次。形体、披风与旗不作碰撞体。
- 这是独立评审工具。选角不受关卡解锁限制。AI、伤害、斩杀判定、计分、微信接口和关卡结束条件由战役工程持有。这里没有替换战斗入口或更改关卡规则。

## 重建与复验

在本目录使用 Node.js 24 和 npm。依次执行 `npm ci`、`npm run build`、`npm test`、`npm run smoke`。最后一项通过本机 Chrome 打开离线文件，Edge 可设环境变量 `BROWSER=msedge`。Creator 构建到 `build/web-mobile` 后运行 `node tools/creator.cjs`。临时服务器只监听回环地址，验证后自行关闭。截图写到 `evidence`。

- 逻辑检查覆盖七套时序、换势和清场、双线几何净缝、单角色尺寸、无彩色顶点、索引、场景脚本标识及正面默认取景。用 `node tools/measure.cjs` 可打印尺寸。
- 实测环境为 Creator 3.8.7 Web Mobile 构建与桌面 Chrome。360 × 640 是浏览器逻辑尺寸，灰阶、暗底、45° 仅为图鉴条件。没有测微信真机、24 敌同屏帧耗、实战地表或五人辨识率。
