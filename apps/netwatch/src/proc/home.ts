/**
 * Your network and the server's own addresses: read in `@nebulahome/geoip`, where `api` reads them too (it decides
 * on its own what your network is, never from a message on the bus).
 */
export {
  FIXED_HOME,
  inRanges,
  parseFibTrie,
  parseInet6,
  parseRoutes,
  rangeSet,
  readHome,
  type HomeNetwork,
} from '@nebulahome/geoip';
