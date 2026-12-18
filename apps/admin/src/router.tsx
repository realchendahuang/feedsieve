import { createRoute, createRootRoute, createRouter } from '@tanstack/react-router';
import { Layout, NotFoundView, RouteErrorView } from './components/layout';
import { AccountsPage } from './pages/AccountsPage';
import { AiReviewsPage } from './pages/AiReviewsPage';
import { ApplicationsPage } from './pages/ApplicationsPage';
import { CommunityAccountsPage } from './pages/CommunityAccountsPage';
import { DashboardPage } from './pages/DashboardPage';
import { FeedbackPage } from './pages/FeedbackPage';
import { KeywordsPage } from './pages/KeywordsPage';
import { ReleasesPage } from './pages/ReleasesPage';
import { SettingsPage } from './pages/SettingsPage';
import { VerifiedPage } from './pages/VerifiedPage';

const strParam = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim().length > 0 ? value : undefined;

const enumParam = <T extends string>(value: unknown, allowed: readonly T[]): T | undefined =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : undefined;

const rootRoute = createRootRoute({
  component: Layout,
  notFoundComponent: NotFoundView,
  errorComponent: ({ error, reset }) => <RouteErrorView error={error} reset={reset} />,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: DashboardPage,
});

const accountsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'accounts',
  component: AccountsPage,
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    draft?: string;
    category?: string;
    q?: string;
    filterCategory?: string;
  } => ({
    draft: strParam(search.draft),
    category: strParam(search.category),
    q: strParam(search.q),
    filterCategory: strParam(search.filterCategory),
  }),
});

const communityRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'community',
  component: CommunityAccountsPage,
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    net?: 'all' | '0' | '1' | '2' | '3+';
    q?: string;
    category?: string;
  } => ({
    net: enumParam(search.net, ['all', '0', '1', '2', '3+'] as const),
    q: strParam(search.q),
    category: strParam(search.category),
  }),
});

const verifiedRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'verified',
  component: VerifiedPage,
  validateSearch: (search: Record<string, unknown>): { q?: string } => ({
    q: strParam(search.q),
  }),
});

const applicationsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'applications',
  component: ApplicationsPage,
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    status?: 'all' | 'verified' | 'pending' | 'approved' | 'rejected';
    q?: string;
  } => ({
    status: enumParam(search.status, [
      'all',
      'verified',
      'pending',
      'approved',
      'rejected',
    ] as const),
    q: strParam(search.q),
  }),
});

const keywordsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'keywords',
  component: KeywordsPage,
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    q?: string;
    view?: 'catalog' | 'config';
  } => ({
    q: strParam(search.q),
    view: enumParam(search.view, ['catalog', 'config'] as const),
  }),
});

const feedbackRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'feedback',
  component: FeedbackPage,
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    tab?: 'samples' | 'rules' | 'reports';
    rule?: string;
  } => ({
    tab: enumParam(search.tab, ['samples', 'rules', 'reports'] as const),
    rule: strParam(search.rule),
  }),
});

const releasesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'releases',
  component: ReleasesPage,
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    kind?: 'all' | 'accounts' | 'keywords';
  } => ({
    kind: enumParam(search.kind, ['all', 'accounts', 'keywords'] as const),
  }),
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'settings',
  component: SettingsPage,
});

// 紧急人工入口（不在主导航展示，可直达或从设置页进入）
const aiReviewsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'ai-reviews',
  component: AiReviewsPage,
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  accountsRoute,
  communityRoute,
  verifiedRoute,
  applicationsRoute,
  keywordsRoute,
  feedbackRoute,
  releasesRoute,
  settingsRoute,
  aiReviewsRoute,
]);

export const router = createRouter({
  routeTree,
  defaultNotFoundComponent: NotFoundView,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
