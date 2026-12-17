# 雁津关 · 微信小游戏提测与体验版发布工具（MUT-255）

## 1. 用途与边界

本目录提供一套**仅用于真机预览与体验版上传**的独立工具链，以及官方口径包体报告采集能力。

- 允许：生成真机预览二维码（`preview`）、上传体验版（`upload`）、采集 `subPackageInfo`、本地包结构校验、静态合规审计。
- 禁止：触发审核、线上发布、提交任何真实密钥/账号到仓库。工具代码中**不存在**审核/发布接口；`--release / --publish / --online / --audit / --submit` 等参数会被直接拒绝（退出码 1）。
- 不修改任何游戏业务逻辑、3D 资产或特效模块。

## 2. 本机环境核实结果（2026-12-17）

| 项 | 结果 |
| --- | --- |
| Node.js | v24.22.0（满足 >=20） |
| npm | 11.19.1 |
| 微信开发者工具 CLI | `C:/Program Files (x86)/Tencent/微信web开发者工具/cli.bat`（存在） |
| miniprogram-ci | 已安装 2.1.31，`Project` / `preview` / `upload` API 可用 |

复验：`node src/cli.js check-env`

## 3. 目录结构

```
tools/wechat-release/
├── package.json                  # 仅 devDependency: miniprogram-ci
├── package-lock.json             # 依赖锁定（不含密钥）
├── .gitignore                    # 排除 config.local.json / *.key / *.pem / node_modules / 产物
├── config.example.json           # 仅字段模板，不含真实值
├── baseline-v0.9.0-rc.2.json     # 本地实测基线（主 3.48MB / 分包 4.97MB / 总 8.44MB）
└── src/
    ├── cli.js                    # 命令入口与参数解析
    ├── env.js                    # 凭证解析、游客号拒绝、发布参数拦截、环境检查
    ├── ci.js                     # miniprogram-ci preview/upload 封装
    ├── size-report.js            # subPackageInfo 结构化报告 + 4M/30M 校验 + 基线增量
    └── audit-local.js            # 静态合规审计
```

## 4. 首次准备（一次性）

1. 安装依赖（仅开发依赖，不含密钥）：
   ```bash
   cd tools/wechat-release
   npm install
   ```
2. 复制 `config.example.json` 为 `config.local.json`，**仅在本地**填写：
   - `appid`：真实小游戏测试 AppID（`wx` + 16 位十六进制，**不能是 touristappid**）
   - `privateKeyPath`：**仓库外**的密钥文件路径，如 `C:/Users/<you>/.wxkeys/yanjin-test.key`
   - `projectPath`：微信构建产物目录（含 `game.json`）
   - `robot`：CI 机器人编号 1~30
   - `uploadVersion` / `uploadDesc`：体验版版本号与备注

   `config.local.json`、`*.key`、`*.pem` 已被 `.gitignore` 排除，**严禁** `git add -f` 它们。

3. 获取上传密钥：微信公众平台 → 开发管理 → 开发设置 → 「小程序代码上传密钥」→ 生成并下载 `.key` 文件；同时在该页启用 CI 机器人并绑定运营者微信号。

> CI 环境可用 `WX_PRIVATE_KEY` 直接注入私钥内容（仅内存，不落盘），配合 `WX_APPID` 使用，不要把 `.key` 拷进仓库。

## 5. 命令速查

```bash
cd tools/wechat-release

# 环境/配置自检
node src/cli.js check-env
node src/cli.js check-config

# 本地包体报告（无需凭证）— 官方口径字段结构、4M/30M 余量、基线增量
node src/cli.js size-report --dir <微信产物目录> --out reports/size.json

# 静态合规审计（无需凭证）
node src/cli.js audit-local --dir <微信产物目录> --out reports/audit.json

# 内置合成用例自检（退出码 0 即通过）
node src/cli.js self-test

# 真机预览二维码（dry-run 不联网、不需要真实凭证）
node src/cli.js preview --dry-run --dir <微信产物目录>
node src/cli.js preview --dir <微信产物目录> --qrcode ./out/preview.png --desc "rc2 真机预览"

# 体验版上传（真实执行需 AppID + 密钥，绝不触发审核/线上）
node src/cli.js upload --dry-run --dir <微信产物目录> --version 0.9.0-rc.2
node src/cli.js upload --dir <微信产物目录> --version 0.9.0-rc.2 --desc "rc2 体验版"
```

`--json` 让 stdout 输出结构化 JSON；`--baseline <path>` 可换基线；`--config <path>` 指定本地配置。

## 6. 环境变量（优先级高于本地配置文件）

| 变量 | 说明 |
| --- | --- |
| `WX_APPID` | 真实小游戏测试 AppID |
| `WX_PRIVATE_KEY_PATH` | 仓库外 `.key` 文件路径 |
| `WX_PRIVATE_KEY` | CI 注入的私钥内容（仅内存） |
| `WX_PROJECT_PATH` | 微信构建产物目录 |
| `WX_CI_ROBOT` | CI 机器人编号 1~30 |
| `WX_UPLOAD_VERSION` | 体验版版本号 |
| `WX_UPLOAD_DESC` | 体验版备注 |

缺少 AppID / 使用 `touristappid` / 密钥路径在仓库内 / 含发布参数时，工具会给出明确中文报错并退出。

## 7. 包体报告字段说明

报告对齐微信官方 `ci.preview` / `ci.upload` 返回的 `subPackageInfo`：

- `__APP__`：主包，红线 **≤ 4 MiB（4,194,304 字节）**；
- 各分包：`name` 为 `game.json` 中声明的 `root`，单包红线 ≤ 4 MiB；
- `__FULL__`：全包，本地全部分包总计红线 **≤ 30 MiB（31,457,280 字节）**；
- 每项含 `bytes / mb / mib / limitBytes / marginBytes / pass / baselineBytes / deltaBytes / deltaPercent`；
- `structure.pass` 校验分包目录、开放数据域 `index.js` 是否存在；
- `overallPass` 为总判定，`false` 时进程退出码 3。

> 本地口径按文件字节累计，官方口径以后续 `preview/upload` 返回的 `subPackageInfo` 为准（编译可能过滤未引用文件，二者会有差异）。基线为 `touristappid` 本地包实测，仅用于增量对比。

## 8. dry-run 自测结果（验收证据）

- `self-test`：PASS（合成用例主包/分包/全包与结构校验均通过，基线增量计算正确）。
- `size-report --dir <v0.9.0-rc.2 解包目录>`：主包 3.48 MB、6 个分包合计 4.97 MB、全包 8.44 MB，主包余量 718,195 字节、总包余量 23,014,921 字节，结构校验通过，**总判定 PASS，退出码 0**。
- `preview/upload --dry-run`：参数解析、本地包体校验均通过，输出计划 JSON，未调用微信接口。
- `preview --dry-run --publish`：被安全护栏拦截，退出码 1。
- `check-env`：CI 调用链就绪（缺真实 AppID/密钥）。

## 9. 常见问题

- **`authorize:fail -12001 invalid scope`**：账号必须是「小游戏」而非「小程序」，且 MP 后台服务类目已填写。
- **好友排行榜空白**：检查 `openDataContext` 目录 `index.js` 是否随包上传，且主域调用 `getOpenDataContext()` 后 `postMessage`。
- **视频按钮灰色**：`GameGlobal.yanjin` 未注入广告位 `adUnitId`，需开通流量主并创建激励视频广告位。
- **真机请求失败**：`project.config.json` 的 `urlCheck=true`，需在 MP 后台配置合法域名。
