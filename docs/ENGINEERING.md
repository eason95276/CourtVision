# 第25秒 | 如何追溯一个赛前判断

## 一次改判

[开拓者对黄蜂](https://nba.weitao.si/#game/espn%3A401910145) 的两份赛前稿保存在不同提交。下表使用北京时间，记录时间取自冻结版本字段，不代表首次公网访问时间。

| 版本 | 资料截止 | 判断 | 证据与限制 |
|---|---|---|---|
| [02:25 初稿](https://github.com/eason95276/CourtVision/blob/4178ce05fddf09b6b9a5a68d6d40b250b95a3dca/public_data/games/espn_401910145.json) | 02:24:57 | 黄蜂 64%，赢 4.5 分，预计总分 222 | 霍勒迪出战存疑，初稿已经指出正常出场将削弱黄蜂的优势。 |
| [06:42 临场](https://github.com/eason95276/CourtVision/blob/09b1344405316ffdbb67e55c2e9221915d7a8466/public_data/games/espn_401910145.json) | 06:40:31 | 开拓者 57%，赢 2.5 分，预计总分 216 | 考虑后场轮换变化与背靠背。首发和个人负荷仍为预计。 |
| [20 点后复盘](https://github.com/eason95276/CourtVision/blob/324ff4dcd925c4c80b826473973c89132c54f8f0/public_data/games/espn_401910145.json) | 终场后 | 开拓者 119 比 108 取胜 | 常规时间 106 平。改判选对了胜方，预想中下半场拉开差距的过程没有兑现。 |

复盘中的胜负、分差和总分分别结算。原始生成稿把市场参考与所选方向写混，还把大分写成小分。网页用独立编辑记录更正，原件仍保留。版本号、内容摘要、开赛时间和预测值发生变化时，旧编辑记录不能套到新稿。标签和数字一致也不能证明推理成立。

## 工程拆解

```mermaid
flowchart LR
 A[历史库与带时间的情报] --> B[计划与实体解析]
 B -->|对象不明| C[澄清]
 B --> D[检索与检查]
 D -->|允许且缺少信息| E[按需补查]
 D --> F[验证与证据选择]
 E --> F
 F --> G[独立判断]
 G --> H[市场复核]
 H --> I[锁定数值与写作]
 I --> J[保存版本]
 J --> K[开赛锁定]
 K --> L[赛果结算和复盘]
 J --> M[只读发布]
 L --> M
```

图中展示整个产品的职责分工。LangGraph 的边只覆盖其中的资料检索与回答过程。对照 [Agent 实现](../v2/pregame_system/agent.py)、[预测存储](../v2/pregame_system/prediction_versions.py)、[赛后检查](../v2/postgame_system/article_contract.py) 和 [网页读取](../web/static-data.js)。

## 数据与模型取舍

按赛季切分。外层验证季用 2024–25，历史测试季用 2025–26。训练内保留最近一季决定早停，随后用训练全窗口重训，避免根据测试集反复调参。15,472 场是原始历史快照的规模，测试季是 1,322 场。比较分差时，线性回归 MAE 11.46，LightGBM 11.63，XGBoost 11.64。复杂模型没有全面胜出。选型依据是验证季，测试结果只报告一次。这是独立基线研究，不能直接拿来和官网不同日期的小样本比输赢。

## 复验入口

在仓库根目录运行下列离线检查。公开页面无需 API Key。Python 测试依赖见 requirements-evaluation.txt。

```sh
python -m unittest discover -s tests/public -v
python -m pytest v2/postgame_system/test_decision_consistency.py -q
python scripts/build_public_site.py
python -m http.server 8000 --bind 127.0.0.1 --directory _site
```

复核失败时先看比赛身份和来源，再核对预测版本、时间、选边与结算。部分历史记录早于这套字段约定，缺少明确关联不能按同版验证通过处理。规则只针对可证明的具体冲突，反事实、引用、分节统计和未知项需要分别判断。
