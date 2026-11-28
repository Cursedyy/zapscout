// @vitest-environment happy-dom
import { createPortal } from 'react-dom';
import { cleanup, render, waitFor, act } from '@testing-library/react';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';
import { afterEach, expect, it } from 'vitest';
import { RouteFavicons } from './route-favicons';

afterEach(cleanup);
const icons = () => Array.from(document.head.querySelectorAll<HTMLLinkElement>('link[rel*="icon"]'))
  .map(link => ({ rel: link.rel, href: link.getAttribute('href'), sizes: link.getAttribute('sizes') }));
const defaults = [
  { rel: 'icon', href: '/favicon.svg', sizes: null },
  { rel: 'alternate icon', href: '/favicon.ico', sizes: null },
  { rel: 'shortcut icon', href: '/favicon.png', sizes: null },
];
const mimo = [
  { rel: 'icon', href: '/mimo/favicon.svg', sizes: null },
  { rel: 'alternate icon', href: '/mimo/favicon.ico', sizes: null },
  { rel: 'shortcut icon', href: '/mimo/favicon-32.png', sizes: '32x32' },
  { rel: 'apple-touch-icon', href: '/mimo/apple-touch-icon.png', sizes: '180x180' },
];

async function mount(pathname: string) {
  const root = createRootRoute({ component: () => <>{createPortal(<RouteFavicons />, document.head)}<Outlet /></> });
  const routes = ['/', '/app', '/mimo', '/mimo/leads', '/revenda', '/mimosa'].map(path =>
    createRoute({ getParentRoute: () => root, path, component: () => <div>Página de teste</div> }));
  const router = createRouter({ routeTree: root.addChildren(routes), history: createMemoryHistory({ initialEntries: [pathname] }) });
  await router.load();
  render(<RouterProvider router={router} />);
  return router;
}

it.each(['/mimo', '/mimo/leads'])('abre %s com os quatro ícones MiMo', async pathname => {
  await mount(pathname);
  await waitFor(() => expect(icons()).toEqual(mimo));
});

it.each(['/', '/app', '/revenda', '/mimosa'])('preserva o favicon padrão em %s', async pathname => {
  await mount(pathname);
  await waitFor(() => expect(icons()).toEqual(defaults));
});

it('troca e restaura os links no mesmo documento por navegação do router', async () => {
  const router = await mount('/app');
  const head = document.head;
  await waitFor(() => expect(icons()).toEqual(defaults));
  for (const to of ['/mimo', '/mimo/leads', '/app', '/mimo', '/revenda']) {
    await act(async () => { await router.navigate({ to }); });
    await waitFor(() => expect(icons()).toEqual(to.startsWith('/mimo') ? mimo : defaults));
    expect(document.head).toBe(head);
  }
});
