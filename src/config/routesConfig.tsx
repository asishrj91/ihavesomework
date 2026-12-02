import { RouteObject, Link } from 'react-router-dom';
import { lazy } from 'react';
const Home = lazy(() => import('../pages/home'));
const ToolsByCategory = lazy(() => import('../pages/tools-by-category'));
const routes: RouteObject[] = [
  { path: '/', element: <Home /> },
  { path: '/categories/:categoryName', element: <ToolsByCategory /> },
  {
    path: '*',
    element: (
      <main id="main-content" className="tool-page empty-state">
        <h1>This tool isn't here.</h1>
        <p>The link may have changed. Let's find what you need.</p>
        <Link className="hero-cta" to="/">
          Back to the workspace
        </Link>
      </main>
    )
  }
];
export default routes;
