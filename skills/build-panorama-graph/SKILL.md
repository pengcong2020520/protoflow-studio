# build-panorama-graph

一项独立业务目标一泳道，至少两条泳道。每条从 L1 主排开始，按步骤依次放置 main-row，分支页放在直接父页下方 sub-row。所有 id 在各自集合中唯一且稳定，lane.locked=false。保留用户已选页面 HTML 与动作。目标页仅一个入口，跳转填 targetNodeId，anchorYRatio 按按钮相对高度估算。状态动作目标为空。每次跳转生成一条 edge。每页尽量精炼，避免重复内容。
