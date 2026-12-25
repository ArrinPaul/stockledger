/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as announcements from "../announcements.js";
import type * as digest from "../digest.js";
import type * as insights from "../insights.js";
import type * as alerts from "../alerts.js";
import type * as allocations from "../allocations.js";
import type * as auditLogs from "../auditLogs.js";
import type * as auth from "../auth.js";
import type * as authApi from "../authApi.js";
import type * as authEmail from "../authEmail.js";
import type * as authInternal from "../authInternal.js";
import type * as invites from "../invites.js";
import type * as invitesInternal from "../invitesInternal.js";
import type * as contact from "../contact.js";
import type * as errorReports from "../errorReports.js";
import type * as crons from "../crons.js";
import type * as customFields from "../customFields.js";
import type * as cycleCounts from "../cycleCounts.js";
import type * as dashboardLayouts from "../dashboardLayouts.js";
import type * as governance from "../governance.js";
import type * as orgDeletion from "../orgDeletion.js";
import type * as http from "../http.js";
import type * as imports from "../imports.js";
import type * as integrations from "../integrations.js";
import type * as itemCategories from "../itemCategories.js";
import type * as items from "../items.js";
import type * as lib_activity from "../lib/activity.js";
import type * as lib_allocationStock from "../lib/allocationStock.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_domain from "../lib/domain.js";
import type * as lib_escapeHtml from "../lib/escapeHtml.js";
import type * as lib_orgData from "../lib/orgData.js";
import type * as lib_openAndRecent from "../lib/openAndRecent.js";
import type * as lib_openReferences from "../lib/openReferences.js";
import type * as lib_usageLimits from "../lib/usageLimits.js";
import type * as lib_webhookEvents from "../lib/webhookEvents.js";
import type * as lib_templates from "../lib/templates.js";
import type * as lib_modules from "../lib/modules.js";
import type * as lib_branding from "../lib/branding.js";
import type * as lib_moduleGuard from "../lib/moduleGuard.js";
import type * as lib_orgFunctions from "../lib/orgFunctions.js";
import type * as lib_rateLimit from "../lib/rateLimit.js";
import type * as lib_stockLedger from "../lib/stockLedger.js";
import type * as lots from "../lots.js";
import type * as notifications from "../notifications.js";
import type * as organizations from "../organizations.js";
import type * as permissions from "../permissions.js";
import type * as purchaseOrders from "../purchaseOrders.js";
import type * as rateLimiting from "../rateLimiting.js";
import type * as reports from "../reports.js";
import type * as resources from "../resources.js";
import type * as salesOrders from "../salesOrders.js";
import type * as savedViews from "../savedViews.js";
import type * as stockMovements from "../stockMovements.js";
import type * as storageBins from "../storageBins.js";
import type * as suppliers from "../suppliers.js";
import type * as templates from "../templates.js";
import type * as modules from "../modules.js";
import type * as branding from "../branding.js";
import type * as onboarding from "../onboarding.js";
import type * as transfers from "../transfers.js";
import type * as units from "../units.js";
import type * as usage from "../usage.js";
import type * as users from "../users.js";
import type * as warehouses from "../warehouses.js";
import type * as workOrders from "../workOrders.js";
import type * as lib_amount from "../lib/amount.js";
import type * as lib_argLimits from "../lib/argLimits.js";
import type * as lib_currencies from "../lib/currencies.js";
import type * as lib_expiry from "../lib/expiry.js";
import type * as lib_hiddenWarehouses from "../lib/hiddenWarehouses.js";
import type * as lib_jwt from "../lib/jwt.js";
import type * as lib_legal from "../lib/legal.js";
import type * as lib_membership from "../lib/membership.js";
import type * as lib_password from "../lib/password.js";
import type * as lib_reportRead from "../lib/reportRead.js";
import type * as lib_reserved from "../lib/reserved.js";
import type * as lib_setupFile from "../lib/setupFile.js";
import type * as lib_widgetAccents from "../lib/widgetAccents.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  announcements: typeof announcements;
  digest: typeof digest;
  insights: typeof insights;
  alerts: typeof alerts;
  allocations: typeof allocations;
  auditLogs: typeof auditLogs;
  auth: typeof auth;
  authApi: typeof authApi;
  authEmail: typeof authEmail;
  authInternal: typeof authInternal;
  invites: typeof invites;
  invitesInternal: typeof invitesInternal;
  contact: typeof contact;
  errorReports: typeof errorReports;
  crons: typeof crons;
  customFields: typeof customFields;
  cycleCounts: typeof cycleCounts;
  dashboardLayouts: typeof dashboardLayouts;
  governance: typeof governance;
  orgDeletion: typeof orgDeletion;
  http: typeof http;
  imports: typeof imports;
  integrations: typeof integrations;
  itemCategories: typeof itemCategories;
  items: typeof items;
  "lib/activity": typeof lib_activity;
  "lib/allocationStock": typeof lib_allocationStock;
  "lib/auth": typeof lib_auth;
  "lib/domain": typeof lib_domain;
  "lib/escapeHtml": typeof lib_escapeHtml;
  "lib/orgData": typeof lib_orgData;
  "lib/openAndRecent": typeof lib_openAndRecent;
  "lib/openReferences": typeof lib_openReferences;
  "lib/usageLimits": typeof lib_usageLimits;
  "lib/webhookEvents": typeof lib_webhookEvents;
  "lib/templates": typeof lib_templates;
  "lib/modules": typeof lib_modules;
  "lib/branding": typeof lib_branding;
  "lib/moduleGuard": typeof lib_moduleGuard;
  "lib/orgFunctions": typeof lib_orgFunctions;
  "lib/rateLimit": typeof lib_rateLimit;
  "lib/stockLedger": typeof lib_stockLedger;
  lots: typeof lots;
  notifications: typeof notifications;
  organizations: typeof organizations;
  permissions: typeof permissions;
  purchaseOrders: typeof purchaseOrders;
  rateLimiting: typeof rateLimiting;
  reports: typeof reports;
  resources: typeof resources;
  salesOrders: typeof salesOrders;
  savedViews: typeof savedViews;
  stockMovements: typeof stockMovements;
  storageBins: typeof storageBins;
  suppliers: typeof suppliers;
  templates: typeof templates;
  modules: typeof modules;
  onboarding: typeof onboarding;
  branding: typeof branding;
  transfers: typeof transfers;
  units: typeof units;
  usage: typeof usage;
  users: typeof users;
  warehouses: typeof warehouses;
  workOrders: typeof workOrders;
  "lib/amount": typeof lib_amount;
  "lib/argLimits": typeof lib_argLimits;
  "lib/currencies": typeof lib_currencies;
  "lib/expiry": typeof lib_expiry;
  "lib/hiddenWarehouses": typeof lib_hiddenWarehouses;
  "lib/jwt": typeof lib_jwt;
  "lib/legal": typeof lib_legal;
  "lib/membership": typeof lib_membership;
  "lib/password": typeof lib_password;
  "lib/reportRead": typeof lib_reportRead;
  "lib/reserved": typeof lib_reserved;
  "lib/setupFile": typeof lib_setupFile;
  "lib/widgetAccents": typeof lib_widgetAccents;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
