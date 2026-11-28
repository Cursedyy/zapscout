import { useRouterState } from '@tanstack/react-router';

/** Kept in the root shell so client navigation also restores the default icons. */
export function RouteFavicons() {
  const pathname = useRouterState({ select: state => state.location.pathname });
  const mimo = pathname === '/mimo' || pathname.startsWith('/mimo/');

  return <>
    <link rel="icon" type="image/svg+xml" href={mimo ? '/mimo/favicon.svg' : '/favicon.svg'} />
    <link rel="alternate icon" href={mimo ? '/mimo/favicon.ico' : '/favicon.ico'} />
    <link rel="shortcut icon" href={mimo ? '/mimo/favicon-32.png' : '/favicon.png'} sizes={mimo ? '32x32' : undefined} />
    {mimo && <link rel="apple-touch-icon" sizes="180x180" href="/mimo/apple-touch-icon.png" />}
  </>;
}
