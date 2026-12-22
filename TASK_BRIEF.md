# Devpost `Open Agentic Web Challenge` — 冲 Top 3 任务书（Track 8：`ClaimLens`）

- **工作目录**：`/Users/zhangyushun/.gemini/antigravity/scratch/ai-whitehat-hunter/track8-open-agentic-web/`（全程严格限定在此目录内工作，绝不触碰 `track7-stellar-hackathon/` 及其他赛道目录）
- **赛事主页**：https://cognizant-agenticweb.devpost.com/
- **官方规则页**：https://cognizant-agenticweb.devpost.com/rules （已于 2026-12-22 逐字核验）
- **官方规范与合规校验仓库**：https://github.com/cognizant-ai-labs/agentic-web （MVP Profile 0.3）
- **截止时间**：**`2027-01-12 00:00 CST`**（2027-01-11 08:00 PT，UTC 16:00）
- **评审时间**：2027-01-11 10:00 PT – 2027-01-18 17:00 PT（结果公布：2027-01-19 PT / 2027-01-20 CST）
- **奖池（现金 + Otari 额度，共 3 个公开现金名额）**：
  - 1st：**\$5,000 USD 现金** + \$1,500 Otari credits + Swag + 官推曝光
  - 2nd：**\$3,000 USD 现金** + \$750 Otari credits + Swag
  - 3rd：**\$2,000 USD 现金** + \$500 Otari credits + Swag

---

## 一、Day-0 资格与红线门禁（已逐字核验）

1. **中国大陆 / 全球个人参赛资格：PASS**
   - 排除地区仅为：`Brazil, Quebec, Russia, Crimea, Cuba, Iran, North Korea` 及美国 OFAC 全面制裁地区；中国大陆与中国香港均未被排除。
   - 非美居民领奖需在获奖后 10 个工作日内提交身份声明与 **W-8BEN** 表格，支持电子银行汇款（60 天内打款）。
   - 当前注册人数：`7,998` 人；官方登记目录 `docs/agentic_websites.md` 已有 80+ 站点。
2. **硬性淘汰红线（绝不可触犯）**：
   - **Stage-1 一票否决**：评委直接运行官方脚本 **`node conformance/check_site.mjs <公网 URL>`**（来自 `cognizant-ai-labs/agentic-web`）。提交的精确 URL 下必须可直接访问合法的 `agent-manifest.json`、浏览器 `runtime/`、`.network.json`、`.well-known/`、`bridge/` 等规范产物。
   - **API Key 零中转红线（违者直接 DQ）**：访客填写的 LLM API Key **必须由浏览器直接发送至 LLM 提供商/路由器（如 OpenAI 兼容端点或 Mozilla Otari），严禁发送到我们的任何后端服务器**。本站采用 **100% 纯静态 HTTPS 托管**（GitHub Pages / Cloudflare Pages），天然零违规。
   - **视频硬规则**：公开 **YouTube** 视频且 **严格 `< 2 分钟`**（目标 `105–112s`），必须展示**真实浏览器内运行的网站操作画面**（严禁 AI 生成的假界面视频；真实浏览器录屏配合自然女声配音、局部缩放标注与单行字幕是 12/17 官方 FAQ 明确允许的）。
   - **站点保活**：主站与第二域名节点必须在 **2027-01-11 至 2027-01-20+** 全程公网 HTTPS `HTTP 200` 免费可访问。

---

## 二、官方评委构成与 Stage-2 满分配方

- **评委名单**：Babak Hodjat（Cognizant CAIO）、Ramesh Raskar（MIT 教授 / Project NANDA 创始人）、Risto Miikkulainen（UT Austin CS 教授）、Toto Bille（Mozilla.ai 高级工程师）、**Madisen Taylor（AI Commons 总监 — 极看重真实医疗/民生社会价值）**。
- **Stage-2 四大等权维度（各 25%，同分顺位依次比较）**：
  1. **Technological Implementation**：MVP Profile 0.3 规范运用深度、客户端运行时质量、安全与防注入机制；
  2. **Design**：完整连贯的产品体验，而非粗糙技术 Demo；
  3. **Potential Impact**：解决真实人群的真实痛点 + **明确加分项：构建并分享给社区的可复用工具或服务**；
  4. **Quality of the Idea**：反直觉、有深度的 Open Agentic Web 原生应用（官方 12/17 FAQ 明确点名：安全与防提示词注入很重要，通用咖啡/披萨店克隆得分低）。
- **竞品避坑**：`docs/agentic_websites.md` 中“通用 Agent 防火墙 / Prompt 注入检查 / Manifest 签名”已有 7–8 个红海同质站点（`Agent Customs`, `Agent Atlas`, `NandaSeal`, `ScopeGate Studio`, `Agent Crash Test`, `Knot Verified`, `Open Agentic Guard`）。**严禁再做通用安全元工具**，改以**医疗保单与理赔核查刚需场景**切入，把安全与隐私作为底层硬核卖点。

---

## 三、选定方案：`ClaimLens` — 隐私优先的医疗保单与拒赔核查光桌

### 核心产品架构（真·双独立域名 + 客户端 PII 气闸 + 确定性代码核验）

1. **Origin 1：主站 `ClaimLens`（Obsidian Telemetry 医疗条款与拒赔光桌）**
   - **客户端 PII 脱敏气闸（纯浏览器本地代码，零明文隐私离开标签页）**：
     - 访客粘贴或选择医疗保单条款、急诊账单或拒赔通知（EOB）时，确定性 JS 在本地将姓名、身份证/SSN、保单号、住院号（MRN）、手机号、邮箱与出生日期替换为 `[PATIENT_1]`、`[POLICY_ID]`、`[HOSPITAL_1]` 等占位符。
     - 界面并排展示 **原始文档 vs 脱敏出站载荷 Diff**（视觉化证明原始隐私永不进入模型或外部域名），并内置 **保单文档间接提示词注入（IPI）清洗器**（防御恶意 PDF/网页条款里藏匿的指令劫持）。
   - **确定性条款与拒赔核算引擎（代码算账，模型只负责理解、路由与解释）**：
     - 用纯确定性 JS 规则引擎计算并附带逐字条文引用：免赔额与共保自付金额、等待期（30/90/180 天）、既往症追溯期、院外特药/靶向药免责漏洞、保证续保风险、内部/外部申诉法定时限倒计时。
     - 所有**不可逆操作**（如签发可验证 **SHA-256 哈希链《正式申诉函 / 投保核查单》**）均遵循官方 `agentify-website` 安全规范：前置只读校验 + 状态版本号防篡改 + 显式确认对话框。
   - **5 秒零密钥评委体验（Persona & Case Switcher）**：
     - 内置 **3 个清晰标注的合成真实高痛点案例**（一键切换，无需输入任何 API Key 即可跑通完整确定性校验 + 跨域演示；同时提供完整 BYOK / OpenAI 兼容 / Mozilla Otari 路由器配置）：
       1. *急诊非定点医院天价账单（Surprise Out-of-Network ER Bill — 触发 No Surprises Act 保护）*
       2. *肿瘤靶向药 / 院外特药拒赔争议（Specialty Drug Exclusion & Prior-Auth Appeal）*
       3. *商业医疗险保证续保与既往症健康告知体检（Guaranteed-Renewal & Pre-Existing Audit）*

2. **Origin 2：独立第二域名 `StatutoryRights Desk`（全网可调用的公开医疗保险法条规则台）**
   - 部署在**独立的第二公网 Origin**（如 Cloudflare Pages 或独立 GitHub Pages 仓库域名），彻底跑通真实的跨域名 Peer-to-Peer 互操作！
   - 收录**真实公开、逐字引用的医疗保险法条与监管规则**（非编造）：
     - 美国联邦 **No Surprises Act**（急诊及非自愿非定点账单保护与平衡计费禁令）
     - 美国 **ACA** 内部申诉（180 天）与外部独立复审时限（72 小时加急 / 45 天常规）
     - 美国 **HIPAA Right of Access**（30 天内获取完整病历与核赔依据权）
     - 中国金融监管总局（原银保监会）**短期健康险保证续保规范、等待期与免责条款显著提示义务**
   - `ClaimLens`（Origin 1）通过 **Consent Card 显式授权弹窗**（清晰展示仅传输脱敏后的险种/拒赔码，**零 PII 跨域**）实时调用 Origin 2；同时 Origin 2 的 `bridge/` 配置 `callerOrigins: ["*"]` 开放只读工具（`lookup_statutory_rights`、`check_appeal_deadline`、`list_jurisdictions`），供全网任意 Open Agentic Website 调用。

3. **社区可复用开源工具包（吃满 Potential Impact 25%）**
   - **`packages/pii-airlock/`（`@claimlens/pii-airlock`）**：零依赖 ESM 模块，任意 Open Agentic Website 仅需 3 行代码即可在调用 LLM 或跨域 Peer 前自动做客户端 PII 脱敏、间接提示词注入清洗，并输出可验证 SHA-256 脱敏回执。
   - **`<claim-lens-badge>` Web Component**：1 行 HTML 即可嵌入第三方健康/金融 Agent 站点的隐私脱敏与法条核验状态徽章。
   - 发布后同步向官方 `cognizant-ai-labs/agentic-web` 的 `docs/agentic_websites.md` 提交 PR，将 `ClaimLens` 与 `StatutoryRights Desk` 加入官方开放网络目录。

---

## 四、推荐开发与验收工作流（使用本机已升级的 3 个黑客松 Skill + 官方规范）

1. **先拉取官方参考基座**：在 `track8-open-agentic-web/` 中克隆或引用 `cognizant-ai-labs/agentic-web` 最新版，仔细阅读 `skills/agentify-website/SKILL.md`、`docs/worldwide_agentic_web_mvp_spec.md`、`conformance/README.md`，原封不动复制官方 `runtime/` 并用 `build_network.mjs --check` 生成与验证全部规范文件（`agent-manifest.json`、`.network.json`、`.well-known/`、`bridge/`、`agent-mcp.json`）。
2. **美观与交互**：遵循 `~/.codex/skills/hackathon-packaging-studio/SKILL.md` 与 `~/.codex/skills/scifi-frontend-viz/SKILL.md`（Obsidian Telemetry 风格，单主色选 **Cryo Emerald `#10E89F`** 或 **Orbital Cyan `#00E5FF`** + **Alert Crimson `#FF2E54`** 高亮高风险拒赔条款，带动画 PII 脱敏数据流拓扑图、5 秒案例切换、2x Retina 桌面/移动端视觉质检）。
3. **强制自动化测试 + Stage-1 官方合规门禁**：
   - 单元测试覆盖 PII 脱敏器（0 漏脱敏）、IPI 注入清洗器、确定性赔付/法条规则引擎、哈希链回执校验；
   - **本地 + 公网部署后，必须对 Origin 1 与 Origin 2 均跑通官方 `node conformance/check_site.mjs`**（零 FAIL、零泄露、零未授权外联）。
4. **视频与提交**：遵循升级后的 `~/.codex/skills/studio-demo-video/SKILL.md` 制作 **`< 2 分钟`（`105–112s`）** 1080p 真实浏览器交互演示视频（`2.0–2.4 Mbps`，`< 35 MB`，自然女声 + 单行磨砂字幕 + 真实浏览器操作流），上传公开 YouTube（用完整 `https://www.youtube.com/watch?v=...` 链接），完善 Devpost 提交材料与 `unslop --strict` 零警告 `README.md`。
