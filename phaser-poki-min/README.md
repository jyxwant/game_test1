# Phaser 3 最小模板（摆荡原型，无广告）

包含内容：
- `index.html`：页面入口，加载 Phaser 与脚本。
- `src/main.js`：最小关卡 + 摆钩逻辑（Matter 约束 + 绳子绘制）。

## 运行方式

1) 启动本地静态服务器（任选其一）
- Node（推荐）：`npx http-server . -p 8080` 或 `npx serve -l 8080`
- Python 3：`python -m http.server 8080`
- PowerShell（IIS Express 如有）：`iisexpress /path:. /port:8080`

2) 打开浏览器访问
- 访问 `http://localhost:8080/phaser-poki-min/`

3) 交互说明
- 鼠标按住：朝点击方向选择最近钩点并挂绳；
- 松开：断开绳索；
- A/D 或 左/右：给角色施加水平微力，帮助摆动；
- W/S：收绳/放绳；
- R：重开关卡；

4) 打包到平台
- 将 `phaser-poki-min/` 目录内容打 ZIP（保留 `index.html` 根目录）。
- 上传到目标平台（如 Poki/itch），本模板不包含任何广告代码。

## 文件结构
- `index.html`：页面入口。
- `src/main.js`：Phaser 配置、场景、挂钩与绳子绘制。

> 物理调试默认关闭；如需查看刚体与碰撞，可把 `matter.debug` 改为 `true`。
