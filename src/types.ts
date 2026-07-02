export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonObject | JsonValue[];

export interface JsonObject {
  [key: string]: JsonValue | undefined;
}

export interface EventricEnvelope<T> {
  success: boolean;
  message: string;
  data: T;
  status?: string;
}

export interface MasterTourApiKey {
  id: string;
  secret: string;
  keyType: string;
  createdDate?: string;
  expirationDate?: string;
}

export interface MasterTourAccount {
  id: string;
  fullName?: string;
  company?: string;
  email?: string;
}

export interface GetKeysResult {
  account: MasterTourAccount;
  keys: MasterTourApiKey[];
}

export interface MasterTourRecord extends JsonObject {
  id?: string;
  createdBy?: string;
  createdDate?: string;
  modifiedBy?: string;
  modifiedDate?: string;
  syncDate?: string;
  syncId?: number;
  voType?: string;
}

export interface Day extends MasterTourRecord {
  tourId?: string;
  name?: string;
  dayDate?: string;
  dayType?: string;
  generalNotes?: string;
  travelNotes?: string;
  hotelNotes?: string;
  city?: string;
  state?: string;
  zipcode?: string;
  country?: string;
  latLong?: string;
  googleMapQuery?: string;
  timeZone?: string;
  latitude?: number;
  longitude?: number;
}

export interface Tour extends MasterTourRecord {
  name?: string;
  days?: Day[];
}

export interface DayEvent extends MasterTourRecord {
  dayId?: string;
  promoterId?: string;
  venueId?: string;
  name?: string;
}

export interface ScheduleItem extends MasterTourRecord {
  tourId?: string;
  parentDayId?: string;
  parentDayEventId?: string;
  scheduleItemTypeId?: string;
  calendarName?: string;
  tag?: string;
  title?: string;
  details?: string;
  isConfirmed?: number | boolean;
  isComplete?: number | boolean;
  startDatetime?: string;
  startTimeZone?: string;
  endDatetime?: string;
  endTimeZone?: string;
  reminderType?: string;
  reminderMessage?: string;
  reminderDatetime?: string;
  timePriority?: string;
}

export interface Company extends MasterTourRecord {
  venueId?: string;
  companyId?: string;
  assignLabel?: string;
  assignPriority?: number;
  companyTypeId?: string;
  parentCompanyId?: string;
  notes?: string;
  assignId?: string;
  name?: string;
}

export interface Contact extends MasterTourRecord {
  venueId?: string;
  contactId?: string;
  assignLabel?: string;
  assignPriority?: number;
  parentContactId?: string;
  mtnId?: string;
  accountId?: number;
  organizationId?: string;
  firstName?: string;
  middleName?: string;
  lastName?: string;
  nickName?: string;
  stageName?: string;
  nationality?: string;
  gender?: string;
  preferredName?: string;
  companyName?: string;
  companyTitle?: string;
  notes?: string;
  birthDate?: string;
  travelAlias?: string;
}

export interface Hotel extends MasterTourRecord {
  hotelTypeId?: string;
  parentHotelId?: string;
  checkinTime?: string;
  checkoutTime?: string;
  milesToAirport?: number;
  notes?: string;
  name?: string;
}

export interface GuestListEntry extends MasterTourRecord {
  eventId?: string;
  guestFirstName?: string;
  guestLastName?: string;
  contactEmail?: string;
  quantity?: string | number;
  instructions?: string;
  paymentStatusCode?: string;
  passTypeRequested?: string;
  requestedBy?: string;
}

export interface PushNotification extends MasterTourRecord {
  title?: string;
  messageBody?: string;
  sentDate?: string;
}

export interface DayNotesUpdate {
  generalNotes: string;
  travelNotes: string;
  hotelNotes: string;
}

export interface ItineraryCreateInput {
  parentDayId: string;
  title: string;
  details: string;
  isConfirmed: boolean;
  isComplete: boolean;
  startDatetime: string;
  endDatetime: string;
  timePriority: string;
}

export interface ItineraryUpdateInput {
  title: string;
  details: string;
  travelDetail: string;
  isConfirmed: boolean;
  isComplete: boolean;
  startDatetime: string;
  endDatetime: string;
  timePriority: string;
}

export interface GuestListCreateInput {
  eventId: string;
  guestFirstName: string;
  guestLastName: string;
  contactEmail: string;
  quantity: string;
  instructions: string;
  paymentStatusCode: string;
  passTypeRequested: string;
  requestedBy: string;
}

export interface GuestListUpdateInput {
  guestFirstName: string;
  guestLastName: string;
  contactEmail: string;
  quantity: string;
  instructions: string;
  paymentStatusCode: string;
  passTypeRequested: string;
  requestedBy: string;
}

export interface MasterTourClientOptions {
  portalBaseUrl?: string;
  apiVersion?: string | number;
  consumerKey?: string;
  consumerSecret?: string;
  fetch?: typeof globalThis.fetch;
  userAgent?: string;
}

export interface MasterTourCredentialOptions extends MasterTourClientOptions {
  username: string;
  password: string;
  preferredKeyType?: string;
}

export interface RequestOptions {
  query?: Record<string, string | number | boolean | undefined>;
  body?: object;
  signed?: boolean;
}

export interface DesktopClientOptions {
  accountId?: string;
  baseUrl?: string;
  clientVersion?: string;
  fetch?: typeof globalThis.fetch;
  selectedOrganizationId?: string | number;
  token?: string;
  tzOffset?: number;
  userAgent?: string;
}

export interface DesktopCredentialOptions extends DesktopClientOptions {
  password: string;
  username: string;
}

export interface DesktopLoginInput {
  password: string;
  username: string;
}

export interface DesktopEnvelope<T> {
  success: boolean;
  message: string;
  data: T;
  endpoint?: string;
  translationKey?: string;
  status?: string;
  isTableRetrieved?: boolean;
  downgradingSoon?: boolean;
}

export interface DesktopAccount extends JsonObject {
  id: string;
  username?: string;
  email?: string;
  password?: string;
  firstName?: string;
  middleName?: string;
  lastName?: string;
  company?: string;
  title?: string;
  phone?: string;
}

export type DesktopLastSyncData = Record<string, [string, string]>;

export interface DesktopUpdatedTablesInput {
  lastSyncedData?: DesktopLastSyncData;
  orgId?: string | number;
  selectedOrganizationId?: string | number;
}

export interface DesktopRetrieveInput {
  lastPrimaryKey?: string;
  lastSyncTime?: string;
  selectedOrganizationId?: string | number;
  voType: string;
}

export interface DesktopRetrieveAllInput {
  maxPages?: number;
  selectedOrganizationId?: string | number;
  voType: string;
}

export interface DesktopRetrieveTreeInput {
  id: string;
  selectedOrganizationId?: string | number;
  voType: string;
}

export interface DesktopUpdateInput {
  data: JsonValue;
  selectedOrganizationId?: string | number;
}

export interface DesktopRetrieveTreeNode extends JsonObject {
  obj?: JsonObject;
}

export type DesktopLoginResponse = DesktopEnvelope<DesktopAccount[]>;
export type DesktopUpdatedTablesResponse = DesktopEnvelope<string[]>;
export type DesktopRetrieveResponse = DesktopEnvelope<JsonObject[]>;
export type DesktopRetrieveTreeResponse = DesktopEnvelope<DesktopRetrieveTreeNode[]>;
export type DesktopUpdateResponse = DesktopEnvelope<JsonValue>;

export interface DesktopRetrieveAllResult {
  isTableRetrieved: boolean;
  items: JsonObject[];
  pagesRetrieved: number;
  voType: string;
}

export interface TouringClientOptions {
  authToken?: string;
  baseUrl?: string;
  clientVersion?: string;
  fetch?: typeof globalThis.fetch;
  userAgent?: string;
}

export interface TouringCredentialOptions extends TouringClientOptions {
  includeAccount?: boolean;
  password: string;
  username: string;
}

export interface TouringLoginInput {
  includeAccount?: boolean;
  password: string;
  username: string;
}

export interface TouringEnvelope<T> {
  success: boolean;
  locale?: string;
  endpoint?: string;
  message: string;
  errors?: JsonValue[];
  translationKey?: string;
  translation?: JsonObject;
  apiService?: string;
  apiVersion?: string;
  data: T;
  meta?: JsonValue;
  accountId?: string;
}

export interface TouringAccount extends JsonObject {
  a_id: string;
  a_username?: string;
  a_first_name?: string;
  a_middle_name?: string;
  a_last_name?: string;
  a_company?: string;
  a_job_title?: string;
  a_phone?: string;
  a_created_date?: string;
  a_modified_date?: string;
}

export interface TouringSubscription extends JsonObject {
  paid?: boolean;
  subscription_level?: string;
  downgrade_date?: string;
}

export interface TouringLoginResponse extends JsonObject {
  token: string;
  account?: TouringAccount;
  subscription?: TouringSubscription;
}

export interface TouringOrganization extends JsonObject {
  id?: string;
  name?: string;
}

export interface TouringSyncRequestScope extends JsonObject {
  organization_id: string;
  map_pin?: {
    regions: JsonValue[];
  };
}

export interface TouringSyncInitialRetrieveInput {
  scope: TouringSyncRequestScope;
  payloadObjectLimit?: number;
  lastSyncMetadata?: JsonObject;
}

export interface TouringSyncRequestIdInput {
  syncRequestId: string;
}

export interface TouringSyncRequestPaging extends JsonObject {
  current_page?: number;
  last_completed_page?: number;
  total_pages?: number;
}

export interface TouringSyncAggregateSummary extends JsonObject {
  completed?: boolean;
  updates_returned?: number;
  updates_remaining?: number;
  updates_total?: number;
}

export interface TouringSyncRequestMetadata extends JsonObject {
  aggregate_summary?: TouringSyncAggregateSummary;
  paging?: TouringSyncRequestPaging;
}

export interface TouringSyncRequest extends JsonObject {
  id?: string;
  metadata?: TouringSyncRequestMetadata;
  status?: string;
}

export interface TouringSyncEntityBucket extends JsonObject {
  updated?: JsonObject[];
  deleted?: JsonValue[];
}

export interface TouringSyncUpdates extends JsonObject {
  [entityName: string]: TouringSyncEntityBucket | JsonValue | undefined;
}

export interface TouringSyncResponse extends JsonObject {
  sync_request: TouringSyncRequest;
  updates?: TouringSyncUpdates;
  _account?: JsonObject;
}

export type TouringOrganizationsResponse = TouringEnvelope<TouringOrganization[]>;
export type TouringSyncRequestRetrieveResponse = TouringSyncResponse;
export type TouringSyncRequestStatusResponse = TouringSyncResponse;
export type TouringPrivacyRequestResponse = TouringEnvelope<JsonObject>;
export type TouringAttachmentDownloadUrlResponse = TouringEnvelope<JsonObject>;

export interface TouringSyncUpdateRecords extends JsonObject {
  [entityName: string]: JsonObject[] | undefined;
}

export interface TouringSyncUpdateRecordData extends JsonObject {
  client?: JsonObject;
  server?: JsonObject;
}

export interface TouringSyncUpdateRecordError extends JsonObject {
  code?: number;
  type?: string;
  message?: string;
  translationKey?: string;
}

export interface TouringSyncUpdateRecordStatus extends JsonObject {
  error?: TouringSyncUpdateRecordError;
}

export interface TouringSyncUpdateRecordResult extends JsonObject {
  data?: TouringSyncUpdateRecordData;
  status?: TouringSyncUpdateRecordStatus;
  conflicts?: JsonValue[];
  conflicts_resolved_sync_id?: string;
}

export interface TouringSyncUpdateEntityResult extends JsonObject {
  persisted?: string[];
  rejected?: string[];
  conflicts?: string[];
  results?: Record<string, TouringSyncUpdateRecordResult>;
}

export interface TouringSyncUpdateSuccessBody extends JsonObject {
  sync_request_id?: string;
}

export interface TouringSyncUpdateConflictBody extends JsonObject {
  data?: JsonObject;
}

export interface TouringSyncRequestUpdateInput {
  organizationId: string;
  updates: TouringSyncUpdateRecords;
}

export type TouringSyncRequestUpdateResponse = TouringSyncUpdateSuccessBody;
