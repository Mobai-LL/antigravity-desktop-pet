# Catgirl Pet Bridge (Antigravity Plugin)

本插件用于将 Antigravity 的生命周期事件（思考、调用工具、报错、任务完成）实时转发到本机运行的 `antigravity-catgirl-pet` 桌宠程序。

- **只读不拦截**：所有 Hook 均返回放行结果，绝不修改或阻塞 Agent 行为。
- **隐私安全**：不转发对话正文、用户输入或文件内容。
- **管理方式**：可在 Antigravity 的 Customizations 页面随时开启或关闭。
