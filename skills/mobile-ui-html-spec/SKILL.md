# mobile-ui-html-spec

交付 375×706 中文高保真移动页面。用单个 div 包裹带行内 style 的 HTML，背景、排版、卡片、边界、细节文案完整。使用系统字体 13–22px，box-sizing:border-box。禁用脚本、style 标签、外部资源、图片链接、表情。每个可点击元素都使用 button data-action="唯一actionId" ，可见文案等于 actions.label，每个按钮恰好一个动作。返回上一级用 back 并将 suggestedTargetTitle 留空。仅状态类用 inline-state 并写 stateDesc，跳转或抽屉必须指定目标，无值的字符串字段填空串。
