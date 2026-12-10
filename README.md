# FTC 2026–2027 Scouting 系统

2026–2027 赛季 FIRST 科技挑战赛「蜂忙不息 BIOBUZZ」比赛侦察（Scouting）系统。
零第三方依赖，纯 Node.js 原生 HTTP 服务 + 单页前端，数据存本地 JSON 文件。

## 目录结构

```
scouting-server/
├── server.js            后端：账号、会话、记录汇总、队名接口、静态文件服务
├── package.json         启动配置（零依赖）
├── data.json            数据文件（用户 / 记录 / 队名记忆），首次运行可为空
└── public/
    └── index.html       前端单体页面：录入、规则、排名、分析
```

## 运行

需要 Node.js 18+。

```bash
cd scouting-server
node server.js
# 或
npm start
```

默认端口 3000，可用环境变量改：

```bash
PORT=8080 node server.js
```

启动后浏览器打开 `http://localhost:3000`。

## 首次使用

1. 打开页面后先**注册**。第一个注册的账号自动成为**主账号**（isHost）。
2. 其他设备打开同一地址，注册普通账号，只用于录入。
3. 主账号可见「数据管理与排名」，普通账号只有「数据录入」和「竞赛规则」。

> 主账号是数据库里第一个用户，删除 data.json 会重置。请勿随意删除。

## 功能

- **四站位侦察本录入**：红①/红②/蓝①/蓝②，每站位一整套字段。
- **按 BIOBUZZ 手册表 10-2 计分**：
  - 远离 LEAVE（自动 3）
  - 停泊 PARK（自动 5 / 手动 5）
  - 蜂巢翻转（自动 20 / 手动 20）
  - 蜂房内花粉/花蜜（2/个）
  - 花朵底部花蜜（5/朵）
  - 已拥有花朵内花粉/花蜜（2/个）
  - 花园内花粉/花蜜（1/个）
- **RP 实时提示**（表 10-3）：蜂群（远离+停泊≥16）、传粉1（≥4翻）、传粉2（≥7翻）、胜+3/平+1。
- **队号自动带出队名**：内置 586 支 2026–2027 赛季队伍（含 125 支中国赛区），输入队号即自动填队名。
- **多场汇总排名**：同一队多场比赛分行列出，队号/队名/名次/累计总分合并单元格。
- **优缺点自动分析**：对比各阶段与全场均值，标出优势与短板。
- **清除排名与分析**：主账号可一键清空全部记录。

## 接口

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | /api/state | 公开 | 是否需要初始化、当前用户 |
| POST | /api/register | 公开 | 注册（第一个即主账号） |
| POST | /api/login | 公开 | 登录，返回 token |
| POST | /api/logout | 登录 | 退出 |
| GET | /api/me | 登录 | 用 token 换用户信息 |
| POST | /api/records | 登录 | 提交一条记录 |
| GET | /api/records | 主账号 | 读取全部记录 |
| DELETE | /api/records | 主账号 | 清空全部记录 |
| GET | /api/users | 主账号 | 账号列表与提交数 |
| GET | /api/teamnames | 登录 | 读取服务器记忆的队名 |
| POST | /api/teamnames | 主账号 | 批量写入队名记忆 |

## 数据

全部数据在 `data.json`：

```json
{
  "users":   [ { "id", "username", "salt", "hash", "isHost", "createdAt" } ],
  "records": [ { "match", "station", "team", "teamName", "score", "rp", ... } ],
  "teamNames": { "19759": "SEEKERS" }
}
```

密码使用 scrypt + 随机盐哈希，不存明文。备份时直接复制 `data.json` 即可。

## 扩展队名库

内置队伍在 `public/index.html` 的 `const TEAM_DB = { ... }` 中，
格式 `队号: "队名"`，按需补充即可（改完刷新页面生效）。
