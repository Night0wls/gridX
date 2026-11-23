export interface coordinates
{
  lat:number;
  long:number;
}

export type UserRole='Area-Engineer'|'Chief-Engineer';

export interface User
{
  id:string;
  fullName:string;
  email:string;
  assignedRegion:string;
  role:UserRole;
}

export type Assets='transformer'|'pole'|'meter'|'switch'|'33kv-feeder'|'400v-drop';

export interface DraftAsset
{
  id:string;
  type:Assets;
  coordinates:coordinates|coordinates[];
  is_Draft:boolean;
  start_pole_id?:String;
  end_point_id?:String;
  length_meter?:Number;
  transformer_id?:String;
  contract_demand_kva?:Number;
}

export type status='draft'|'pending-review'|'approved'|'rejected';

export interface DraftProject
{
  projectId:string;
  title:string;
  projectStatus:status;
  assets:DraftAsset[];
  createdBy:string;
  createdAt:string;
}

export type ValidationStatus = 'passed' | 'warning' | 'blocked';

export interface ValidationRule {
  id: string;
  title: string;
  description: string;
  status: ValidationStatus;
}

export interface CapacityImpact {
  targetAssetId: string;
  voltageRating: string;
  ratedCapacityKva: number;
  currentLoadKva: number;
  proposedLoadKva: number;
  isCapacityExceeded: boolean;
  recommendedResolution: string;
}

//To send backend
export interface SimulationPayload {
  projectId: string;
  draftAssets: DraftAsset[];
}

//Backend Simulation Engine Result
export interface SimulationResult {
  simulationId: string;
  status: 'safe' | 'warning' | 'critical';
  voltageDropPercent: number;
  capacityImpacts: CapacityImpact[];
  rulesTriggered: ValidationRule[];
  runAt: string;
}

export interface ApprovalTicket {
  ticketId: string;
  projectId: string;
  requestedBy: string;
  assignedTo: string;
  simulationResultId: string;
  status: 'pending' | 'approved' | 'rejected_with_notes';
  reviewNotes?: string;
  submittedAt: string;
  reviewedAt?: string;
}