# Trilingual Dictionary

一个 Obsidian 插件，支持中文、英文、日文三种语言的查词功能。

## 功能特点

- **三语言支持**：中文、英文、日文互译查词
- **多维度释义**：提供定义、翻译和例句
- **免费 API**：基于免费接口，无需配置 API Key
- **无缝集成**：直接在 Obsidian 中使用

## 安装

### 方式一：Obsidian 社区插件（推荐）

1. 打开 Obsidian
2. 进入 Settings → Plugins
3. 搜索 "Trilingual Dictionary"
4. 点击安装并启用

### 方式二：手动安装

1. 从 [Release](https://github.com/kinghaonan/trilingual-dictionary/releases) 下载 `obsidian-trilingual-dictionary.zip`
2. 解压后将文件夹放入 Obsidian vault 的 `.obsidian/plugins/` 目录
3. 在 Obsidian 中启用插件

## 使用方法

1. 选中需要查询的词汇
2. 右键选择 "Trilingual Dictionary" 或使用命令面板
3. 插件将显示该词汇的多语言释义

## 开发

```bash
# 安装依赖
npm install

# 开发模式
npm run dev

# 构建发布版本
npm run build
```

## 技术栈

- TypeScript
- Obsidian API
- 免费词典 API

## 许可证

MIT
