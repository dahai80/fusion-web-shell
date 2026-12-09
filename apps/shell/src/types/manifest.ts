/** Manifest schema v1 (PRD §5.1). Single source for shell-side types. */
export type DeviceMode = 'desktop' | 'mobile-ready' | 'mobile-readonly' | 'desktop-only';

/**
 * Schema v1 ext fields (issue #24, fusion-all-gui-1020 §5): optional module
 * registrations for ⌘K search, sub-page deep links and the notification
 * center. Gateway pass-through of these fields is tracked upstream.
 */
export interface SearchProvider {
    id: string;
    label: string;
    label_en?: string;
    /** Gateway-absolute path queried as `${endpoint}?q=<query>`. */
    endpoint: string;
}

export interface ModulePage {
    /** In-module hash route, e.g. '/runs'. Deep link: `${entry}#${route}`. */
    route: string;
    title: string;
    title_en?: string;
    /** Delivery layer (agent-studio E8, issue #153): 'dev' = local daemon
     *  direct-connect, 'prod' = governance/budget/audit surface. Absent when
     *  the manifest serving chain strips it — the shell then renders one
     *  flat page list (honest degradation). */
    layer?: 'dev' | 'prod';
    /** Entry-consolidation tier (issue #213): 'primary' pages are landmark
     *  candidates, 'settings' pages stay out of the sidebar (command palette
     *  still indexes them). Default 'primary'; absent fields on every page
     *  keep the flat rendering (honest degradation, same chain as `layer`). */
    tier?: 'primary' | 'settings';
    /** Landmark (issue #213): groups this page under one Tier-1 entry. The
     *  first primary page in a landmark is its default route. Rendered
     *  verbatim as the row label. */
    landmark?: string;
}

export type NotificationKind = 'approvals' | 'runs' | 'engine' | 'tasks';

export interface NotificationSource {
    id: string;
    label: string;
    label_en?: string;
    /** Gateway-absolute path polled for `{ count, items: [...] }`. */
    endpoint: string;
    kind: NotificationKind;
}

export interface ModuleManifest {
    id: string;
    title: string;
    title_en?: string;
    version?: string;
    path: string;
    icon?: string;
    entry: string;
    health?: string | null;
    backend?: string | null;
    devices: DeviceMode[];
    category: 'platform' | 'domain' | 'infra' | 'dev' | 'core' | 'governance';
    unreachable?: boolean;
    searchProviders?: SearchProvider[];
    pages?: ModulePage[];
    notifications?: NotificationSource[];
    home?: HomeCard[];
    homeProjects?: HomeProjectSource[];
    /** Permissions-Policy features the module's iframe needs (issue #66). */
    permissions_policy?: string[];
    /** Schema v2 menu grouping (issue #71): sibling apps under one menu. */
    group?: string;
    group_title?: string;
    group_title_en?: string;
    /** Ordering hint within the group (issue #71). */
    sort?: number;
    /** Deep-link routing mode (issue #169): 'hash' (default) appends
     *  `${entry}#${route}`; 'path' appends the route to the entry path —
     *  path-router apps (Next.js) cannot see URL fragments. Absent = 'hash'. */
    router?: 'hash' | 'path';
    /** Schema v3 model-policy family (issue #114): module consumes models. */
    model_capable?: boolean;
    /** Module-declared domain knowledge; admin governs it in Settings. */
    suggested_model?: string;
}

/**
 * Home-page contribution (issue #32, gateway #263): one card a module
 * renders on the shell Home landing. route is a module-relative deep link
 * of the same form as ModulePage.route.
 */
export interface HomeCard {
    id: string;
    title: string;
    title_en?: string;
    description?: string;
    description_en?: string;
    route: string;
    /** true = also surface as a suggested chip under the message box. */
    chip?: boolean;
}

/**
 * Home projects/spaces poll source (issue #41, gateway #273): the shell
 * host polls `${endpoint}` for `{ items: [...] }` and renders the entries
 * in the Home "项目/空间" section, same contract family as notifications.
 */
export interface HomeProjectSource {
    id: string;
    label: string;
    label_en?: string;
    /** Gateway-absolute path polled for `{ items: [...] }`. */
    endpoint: string;
}
