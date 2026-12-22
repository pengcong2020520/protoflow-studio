import { icons } from './icons'
export const frameDoc = (html: string) =>
  '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><style>*{box-sizing:border-box}body{margin:0;width:375px;height:706px;background:white;overflow:auto;font:14px/1.5 -apple-system,BlinkMacSystemFont,PingFang SC,sans-serif;color:#181d24;font-variant-numeric:tabular-nums}button{font:inherit;text-wrap:balance}::-webkit-scrollbar{display:none}</style><body>' +
  icons(html) +
  '</body></html>'
