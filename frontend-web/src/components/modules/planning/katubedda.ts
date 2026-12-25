import type { DraftInput } from './NetworkEditor';
export const example: DraftInput = {
  "draft_name": "Katubedda North LV Extension",
  "description": "One-pole LV ABC extension from P-105 to supply a new house.",
  "staged_elements": [
    {
      "element_type": "POLE",
      "code": "P-D01",
      "geometry": {
        "type": "Point",
        "coordinates": [
          79.9012,
          6.7983
        ]
      },
      "properties": {
        "feeder_code": "11kV-F04",
        "pole_type": "SPUN_CONCRETE",
        "height_meters": 10.0
      }
    },
    {
      "element_type": "CONDUCTOR",
      "code": "SPAN-105-D01",
      "properties": {
        "start_pole_code": "P-105",
        "end_pole_code": "P-D01",
        "voltage_level": "400V_LV",
        "conductor_type": "ABC_70MM"
      }
    },
    {
      "element_type": "METER",
      "code": "MTR-D01",
      "geometry": {
        "type": "Point",
        "coordinates": [
          79.9013,
          6.7984
        ]
      },
      "properties": {
        "transformer_code": "DT-0482",
        "customer_name": "New Residence (Katubedda North)",
        "account_no": "ACC-D001",
        "contract_demand_kva": 5.0,
        "tariff_category": "DOMESTIC"
      }
    }
  ]
};
