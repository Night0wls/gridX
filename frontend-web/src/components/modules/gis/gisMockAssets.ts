
import {
  INITIAL_SUBSTATIONS,
  INITIAL_FEEDERS,
  INITIAL_POLES,
  INITIAL_CONDUCTORS,
  INITIAL_TRANSFORMERS,
  INITIAL_SWITCHES,
  INITIAL_METERS,
} from '../../../services/mockData';

import type { SearchAsset } from './gisHelpers';

export function getMockGisAssets(): SearchAsset[] {
  return [
    ...INITIAL_SUBSTATIONS.map(asset => ({
      id: asset.id,
      code: asset.code,
      name: asset.name,
      type: 'Substation',
      coordinates: asset.coordinates,
      details: [
        ['Code', asset.code],
        ['Primary Voltage', `${asset.primary_voltage_kv} kV`],
        ['Secondary Voltage', `${asset.secondary_voltage_kv} kV`],
        ['Capacity', `${asset.capacity_mva} MVA`],
        ['Status', asset.is_draft ? 'Draft' : 'Live'],
      ] as Array<[string, string]>,
    })),

    ...INITIAL_FEEDERS.map(asset => ({
      id: asset.id,
      code: asset.code,
      name: asset.code,
      type: 'Feeder',
      details: [
        ['Feeder Code', asset.code],
        ['Voltage', `${asset.voltage_kv} kV`],
        ['Maximum Capacity', `${asset.max_capacity_amps} A`],
        ['Status', asset.status],
        ['Substation', asset.substation_id],
      ] as Array<[string, string]>,
    })),

    ...INITIAL_POLES.map(asset => ({
      id: asset.id,
      code: asset.code,
      name: asset.code,
      type: 'Pole',
      coordinates: asset.coordinates,
      details: [
        ['Pole Code', asset.code],
        ['Feeder', asset.feeder_code],
        ['Pole Type', asset.pole_type],
        ['Height', `${asset.height_meters} m`],
        ['Condition', asset.status],
      ] as Array<[string, string]>,
    })),

    ...INITIAL_CONDUCTORS.map(asset => ({
      id: asset.id,
      code: asset.code,
      name: asset.code,
      type: 'Conductor',
      coordinates: asset.coordinates[0],
      details: [
        ['Segment', asset.code],
        ['Feeder', asset.feeder_code],
        ['Start Pole', asset.start_pole_code],
        ['End Pole', asset.end_pole_code],
        ['Voltage', asset.voltage_level],
        ['Length', `${asset.length_meters} m`],
      ] as Array<[string, string]>,
    })),

    ...INITIAL_TRANSFORMERS.map(asset => ({
      id: asset.id,
      code: asset.code,
      name: asset.code,
      type: 'Transformer',
      coordinates: asset.coordinates,
      details: [
        [
          'Voltage level',
          `${asset.primary_voltage_v / 1000}kV / ${asset.secondary_voltage_v}V`,
        ],
        ['GPS coordinates', asset.coordinates.join(', ')],
        ['Connected feeder', asset.feeder_code],
        ['Connected pole', asset.pole_code],
      ] as Array<[string, string]>,
    })),

    ...INITIAL_SWITCHES.map(asset => ({
      id: asset.id,
      code: asset.code,
      name: asset.code,
      type: 'Switch',
      coordinates: asset.coordinates,
      details: [
        ['Switch Code', asset.code],
        ['Connected Pole', asset.pole_code],
        ['Switch Type', asset.switch_type],
        ['Rated Current', `${asset.rated_current_amps} A`],
        ['Current State', asset.current_state],
      ] as Array<[string, string]>,
    })),

    ...INITIAL_METERS.map(asset => ({
      id: asset.id,
      code: asset.meter_no,
      name: asset.customer_name,
      type: 'Meter',
      coordinates: asset.coordinates,
      details: [
        ['Meter Number', asset.meter_no],
        ['Customer', asset.customer_name],
        ['Transformer', asset.transformer_code],
        ['Tariff', asset.tariff_category],
        ['Priority', asset.priority_level],
      ] as Array<[string, string]>,
    })),
  ];
}
