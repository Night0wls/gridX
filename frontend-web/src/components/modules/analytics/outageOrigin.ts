import type {
  AnalyticsNetworkSnapshot,
  FaultOriginOption,
} from './outageTraversal';

export const UNSUPPORTED_START_MESSAGE =
  'An outage cannot start from this asset. Choose a switch, pole or transformer.';

/**
 * Find where an outage should start for an asset picked on another screen.
 * A meter has no switchgear of its own, so its transformer is used instead.
 */
export function findStartOrigin(
  network: AnalyticsNetworkSnapshot,
  assetId: string
): FaultOriginOption | null {
  const isAsset = (asset: { id: string; code: string }) =>
    asset.id === assetId || asset.code === assetId;

  const direct = network.originOptions.find(isAsset);
  if (direct) return direct;

  const meter = network.meters.find(isAsset);
  if (!meter) return null;
  return (
    network.originOptions.find(
      opt => opt.kind === 'TRANSFORMER' && opt.code === meter.transformerCode
    ) ?? null
  );
}

/**
 * Pick the place to check when the network loads: keep the current one if it
 * still exists, otherwise use the first switch that is carrying power.
 */
export function chooseInitialOrigin(
  network: AnalyticsNetworkSnapshot,
  currentCode: string
): FaultOriginOption | null {
  return (
    network.originOptions.find(opt => opt.code === currentCode) ??
    network.originOptions.find(
      opt =>
        opt.kind === 'SWITCH' && network.switchDefaults[opt.code] !== 'OPEN'
    ) ??
    network.originOptions[0] ??
    null
  );
}
