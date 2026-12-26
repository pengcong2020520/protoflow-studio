import { buildInfo, packaging } from './build-info.ts'

export default () => packaging(buildInfo(), process.platform, process.env)
