# mobile-ui-html-spec

交付 375×706 中文移动界面。单个 div 包裹行内样式 HTML，box-sizing:border-box。用系统字体建立有明显比例的字阶，正文 14–16px，说明与标签至少 12px。按内容决定标题和关键数据大小，允许有力的大字，避免全屏等粗等大。控件点击区至少 44px 高。首屏阅读顺序由任务决定，减少边框，用留白、基线、字重和有含义的图形组织内容。

每个操作用 button data-action="唯一actionId"，可见文案等于 actions.label，每个按钮恰好一个动作。返回上一级用 back 并将 suggestedTargetTitle 留空。仅状态类用 inline-state 并写 stateDesc，跳转或抽屉必须指定目标，无值的字符串字段填空串。禁用脚本、style 标签、外部资源、图片链接、表情。图形可用本页内联静态 SVG，控件图标用 data-icon。
