# rwmod-knowledge-base

这是《铁锈战争》1.15 模组的属性参考库。[RWMod Toolkit](https://github.com/RWMod-Toolkit/rwmod-toolkit) 用它查询属性的适用分区、值类型、版本和来源，也会在预检时核对修改。作者可以直接阅读 JSON，Agent 可以通过 CLI 或 MCP 按 `specId` 读取规范和证据。

## 从一个属性开始

从[工具包发布页](https://github.com/RWMod-Toolkit/rwmod-toolkit/releases)下载 Agent 包即可使用内置知识库。也可将本仓库克隆到工具包的 `knowledge/` 目录，或设置 `RWMOD_KNOWLEDGE_ROOT` 指向含 rustedwarfare-rwmod 的目录。

在工具包根目录运行下列命令，先搜 `maxHp`，再用返回的 `specId` 查询详情。

```powershell
node .\rwmod.mjs search maxHp --json
node .\rwmod.mjs get --spec-id "<结果中的 specId>" --json
```

首次查询可能创建 SQLite 索引。源数据以本库的 JSON 为准。公开发行仅包含经整理的规范及其校验工具，原始资料、审核与冲突记录由维护者另行保管。

## 数据

- 1,105 个全局唯一代码项
- 29 个分区，其中 22 个可创建、7 个仅用于归类
- 27 个值类型
- 1 个游戏版本

最终数据位于 `rustedwarfare-rwmod/`，由一份 `DataBaseManifest.json` 和五张 JSON 表组成。其中包含依 MIT 许可使用的 RWini Plugin 2.1.4 数据。分发时请保留 [NOTICE](NOTICE)、[项目许可证](LICENSE)和 [RWini 许可](LICENSES/RWini-Plugin-MIT.txt)。

## 可选源码扩展

想看多个属性如何组合，可在本仓库根目录初始化[进阶配方库](https://github.com/RWMod-Toolkit/rwmod-pattern-library)子模块。

```powershell
git submodule update --init extensions/rwmod-pattern-library
```

## 配套工具

- [工程图扩展](https://github.com/RWMod-Toolkit/codegraph-rwmod/releases/latest)：不需要修改扩展源码时，可直接安装预构建的 RWMod CodeGraph。
- [模拟器](https://github.com/RWMod-Toolkit/rwmod-simulator)支持在 1.15 环境中用沙盒或无窗口场景验证运行行为。

## 校验

需要 Node.js >=22：

```powershell
npm test
```

在已安装知识库的工具包根目录验证索引。

```powershell
node .\rwmod.mjs kb check --json
```

## 本地构建输入

本仓库随工具包分发，不单独发布下载包。

维护者运行 `npm run release` 会生成三种压缩包：

- `release/rwmod-knowledge-base-<版本>-lite.zip`：只含最终规范数据，不含 `rwmod-pattern-library`。
- `release/rwmod-knowledge-base-<版本>-full.zip`：含最终规范数据和模式库，直接解压到 `rwmod-toolkit` 根目录即可。
- `release/rwmod-knowledge-base-<版本>-source.zip`：可审计源码与校验脚本。

每个包都带 `PACKAGE-README.md`；`SHA256SUMS.txt` 和 `release.json` 记录 artifact role、archiveRoot、入口、提交、dirty、能力和校验值，主工具包只按清单聚合。

公开构建使用已初始化的配方库子模块。构建前确认其提交与主仓记录一致，发布前核对 `full` 包内的配方和场景清单。
