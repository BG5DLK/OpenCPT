# Open CPT

Open CPT 是一个在浏览器里运行的持续性操作测验。它把刺激呈现、输入记录和结果导出放在同一个 HTML 文件里，适合用来搭建注意研究的任务流程。

## 运行

下载并打开 [CPT_revised.html](CPT_revised.html)（v2.6.12-data）。当前版保留 CPT-X、AX、IP 和视听数字模式。打开页面后先确认范式和刺激间隔，再进入练习。默认 CPT-X 正式阶段有 360 个试次，每 60 个试次休息一次。

结果页可导出逐试次 CSV。一般先查看命中、遗漏、错报和反应时，再结合所选范式解释 d′ 或条件间差异。提前结束的会话和计时排除也会留在记录中。视听研究还需确认设备的实际音频延迟。

[GitHub Pages 在线入口](https://bg5dlk.github.io/OpenCPT/) 已更新。[v2.6.8-dev 文件](OpenCPT_v2.6.8-dev.html) 仍可查阅。原引用是 Jiang, X. (2026), *Open CPT: An Open-Source Browser-Based Continuous Performance Test Platform for Experimental Research*。复用时请保留 HTML 的原有署名和 CC BY 4.0 声明。 [原仓库引用](https://doi.org/10.5281/zenodo.24182797) · [HTML 内保留的引用](https://doi.org/10.5281/zenodo.23092731) · [仓库许可证](LICENSE)

## 核对结果

[方法](docs/METHODS.md) · [数据字典](docs/DATA_DICTIONARY.md) · [验证与测试命令](docs/VALIDATION.md) · [变更记录](CHANGELOG.md)

`samples/` 中是浏览器自动化生成的模拟 CSV。软件供科研使用，个体临床解释仍待验证。

*AI 使用披露：本次仓库迁移、独立测试改编和说明文字有 ChatGPT（Codex）协助。*
