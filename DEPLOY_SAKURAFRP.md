# 服务器部署与 Sakura Frp（樱花 Frp）内网穿透指南

本游戏采用**同源 HTTP + WebSocket 一体化服务**（默认端口 **`3001`**），一份进程同时托管前端页面与多人联机 WebSocket（`/ws`）。只需一条 **Sakura Frp TCP 隧道**，朋友就能直接用手机或电脑浏览器打开联机，无需域名、备案或额外配置 SSL 证书。

---

## 一、环境要求

- **Node.js 20 LTS 或更高版本**（命令行运行 `node -v` 查看）
- 如需国内 npm 加速：
  ```bash
  npm config set registry https://registry.npmmirror.com
  ```

---

## 二、部署到服务器

把整个项目目录上传到你的 Windows 电脑/服务器或 Linux 服务器（`node_modules`、`dist` 不用上传，在服务器上重新安装和构建即可）。

### 1. 安装依赖并构建生产包

进入项目目录后执行：

```bash
npm install
npm run build
```

构建成功后会生成：
- `dist/`（前端生产包，已自动移除所有开发期演示工具）
- `server/dist-engine/`（服务端共享引擎编译产物）

### 2. 启动多人游戏服务

```bash
npm start
```

看到如下输出即启动成功：

```text
  德州扑克 · 自建一体化服务器已启动！
  本机访问:   http://127.0.0.1:3001
  局域网访问: http://192.168.x.x:3001
  WebSocket:  ws://127.0.0.1:3001/ws
  健康检查:   http://127.0.0.1:3001/api/health
```

> 可通过环境变量 `PORT`（默认 `3001`）和 `HOST`（默认 `0.0.0.0`）修改监听端口和地址：
> - Windows PowerShell：`$env:PORT=3001; npm start`
> - Linux：`PORT=3001 npm start`

### 3. 后台常驻运行（关掉终端也不停服）

#### Linux（推荐 systemd）

```bash
sudo tee /etc/systemd/system/texas-holdem.service > /dev/null <<EOF
[Unit]
Description=Texas Holdem Multiplayer Server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$(whoami)
WorkingDirectory=$(pwd)
Environment=PORT=3001
Environment=HOST=0.0.0.0
ExecStart=$(which node) server/index.mjs
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now texas-holdem
sudo systemctl status texas-holdem
```

常用运维命令：
- 查看日志：`sudo journalctl -u texas-holdem -f`
- 重启服务：`sudo systemctl restart texas-holdem`
- 停止服务：`sudo systemctl stop texas-holdem`

#### Windows / 跨平台（推荐 PM2）

```bash
npm install -g pm2
pm2 start server/index.mjs --name texas-holdem
pm2 save
```

查看状态/日志/重启：
```bash
pm2 status
pm2 logs texas-holdem
pm2 restart texas-holdem
```

> 后续每次更新代码后，只需重新运行：`npm run build` 然后重启服务（`sudo systemctl restart texas-holdem` 或 `pm2 restart texas-holdem`）。

---

## 三、配置 Sakura Frp（樱花 Frp）

### 1. 注册并创建 TCP 隧道

1. 打开 Sakura Frp 官网：`https://www.natfrp.com/` 并登录。
2. 左侧菜单进入 **服务 → 隧道列表 → 创建隧道**。
3. 按以下参数填写：
   - **节点**：选离你和朋友都近、延迟低的中国大陆普通节点（支持 TCP 即可）。
   - **隧道类型**：**`TCP 隧道`**（不要选 HTTP/HTTPS，TCP 才能同时直通网页和 WebSocket 且免域名备案）。
   - **隧道名称**：随意，例如 `texas-holdem`。
   - **本地 IP**：`127.0.0.1`
   - **本地端口**：`3001`（若改过 `PORT` 环境变量，这里填对应端口）。
   - **远程端口**：留空自动分配，或填写未被占用的端口。
4. 点击 **创建**。

### 2. 在服务器上启动 Sakura Frp 客户端

- **方式 A：图形界面客户端（Windows / 桌面 Linux 最省心）**
  1. 在 Sakura Frp 后台 **服务 → 软件下载** 下载对应系统的客户端并登录（或填入访问密钥）。
  2. 在「隧道」页找到刚创建的 `texas-holdem` 隧道，点击开关启动。
  3. 打开日志，找到类似下面的连接地址：
     `sh-bgp.frp-xxx.top:12345`

- **方式 B：命令行 `frpc`（无桌面 Linux 服务器推荐）**
  1. 在 Sakura Frp 后台 **隧道列表** 中点击该隧道的 **操作 → 配置文件 / 启动命令**，复制类似命令：
     ```bash
     frpc -f <你的访问密钥>:<隧道ID>
     ```
  2. 直接运行后，日志中会出现公网连接地址（例如 `sh-bgp.frp-xxx.top:12345`）。
  3. 若需长期后台运行，可将 `frpc` 配置进 `systemd` 或 `screen`/`tmux`。

---

## 四、联机与连通性验证

1. **先测本机**：浏览器打开 `http://127.0.0.1:3001/api/health`，看到 `{"ok":true,"service":"cheat-texas-holdem",...}` 表示游戏服务正常。
2. **再测外网**：浏览器打开 `http://<你的节点域名>:<远程端口>/api/health`，同样返回 `{"ok":true,...}` 表示樱花 Frp 穿透成功。
3. **邀请朋友开玩**：
   - 把 `http://<你的节点域名>:<远程端口>/` 发给朋友即可（网页同源会自动连接 `ws://<节点域名>:<远程端口>/ws`）。
   - 房主创建房间后，也可点击顶栏 **「邀请」** 按钮复制带 `?room=XXXX` 的直达房间链接。

### 常见连不上排查（3 步）

1. **本机 `/api/health` 打不开**：检查 `npm start` / `pm2` / `systemd` 是否正在运行，以及是否先执行了 `npm run build` 生成 `dist/` 和 `server/dist-engine/`。
2. **本机能开、外网打不开**：确认 Sakura Frp 隧道状态为在线、隧道类型是 **TCP**、本地 IP 是 `127.0.0.1`、本地端口与 `PORT`（默认 `3001`）一致。
3. **同一 Wi-Fi 下手机访问局域网 IP 打不开**：检查 Windows 防火墙或 Linux `ufw` 是否放行了 TCP `3001` 端口（走 Sakura Frp 本机 `127.0.0.1` 时通常不受外网防火墙影响）。
