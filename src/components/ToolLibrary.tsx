import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Helmet } from 'react-helmet';
import { Icon } from '@iconify/react';
import Search from '@mui/icons-material/Search';
import LockOutlined from '@mui/icons-material/LockOutlined';
import Close from '@mui/icons-material/Close';
import { Button, IconButton } from '@mui/material';
import {
  filterTools,
  getToolsByCategory,
  getToolCategories,
  tools
} from '../tools';
import { validNamespaces } from '../i18n';
import { getBookmarkedToolPaths } from '../utils/bookmark';
import ToolCard from './allTools/ToolCard';
import QuickConverter from './QuickConverter';
const featuredPaths = [
  'career/resume-builder',
  'number/sum',
  'number/byte-converter',
  'converters/convert-to-jpg',
  'pdf/merge-pdf',
  'json/prettify',
  'time/time-between-dates',
  'image-generic/resize',
  'string/word-counter'
];
const categoryOrder = [
  'career',
  'number',
  'converters',
  'time',
  'image-generic',
  'pdf',
  'string',
  'video',
  'audio',
  'json',
  'csv',
  'xml',
  'list',
  'png',
  'gif'
];
export default function ToolLibrary({ category }: { category?: string }) {
  const { t } = useTranslation(validNamespaces);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const query = params.get('q') || '';
  const view = params.get('view') || 'featured';
  const showHero = !category && view !== 'saved';
  const [saved, setSaved] = useState(getBookmarkedToolPaths);
  const [limit, setLimit] = useState(12);
  const searchRef = useRef<HTMLInputElement>(null);
  const categories = getToolsByCategory([], t).sort(
    (a, b) => categoryOrder.indexOf(a.type) - categoryOrder.indexOf(b.type)
  );
  const currentCategory = categories.find((item) => item.type === category);
  useEffect(() => {
    const update = () => setSaved(getBookmarkedToolPaths());
    window.addEventListener('bookmarks-changed', update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener('bookmarks-changed', update);
      window.removeEventListener('storage', update);
    };
  }, []);
  useEffect(() => {
    setLimit(12);
  }, [category, query, view]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const updateSearch = (value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set('q', value);
    else next.delete('q');
    setParams(next, { replace: true, preventScrollReset: true });
  };
  let candidates = category
    ? tools.filter((tool) =>
        getToolCategories(tool).some((type) => type === category)
      )
    : tools;
  if (view === 'saved')
    candidates = candidates.filter((tool) => saved.includes(tool.path));
  let results = filterTools(candidates, query, [], t);
  if (!category && !query && view === 'featured')
    results = [...results].sort((a, b) => {
      const rank = (path: string) =>
        featuredPaths.includes(path)
          ? featuredPaths.indexOf(path)
          : featuredPaths.length;
      return rank(a.path) - rank(b.path);
    });
  const heading = query
    ? 'Search results'
    : currentCategory?.rawTitle ||
      (category
        ? 'Category not found'
        : view === 'saved'
          ? 'Your saved tools'
          : view === 'all'
            ? 'All tools'
            : 'Your everyday essentials');
  const searchField = (
    <div className="library-search">
      <Search sx={{ color: 'text.secondary' }} />
      <input
        ref={searchRef}
        aria-label="Search tools"
        placeholder="What do you need to get done?"
        value={query}
        onChange={(e) => updateSearch(e.target.value)}
      />
      {query ? (
        <IconButton
          size="small"
          aria-label="Clear search"
          onClick={() => updateSearch('')}
        >
          <Close fontSize="small" />
        </IconButton>
      ) : (
        <kbd>Ctrl K</kbd>
      )}
    </div>
  );
  return (
    <>
      <Helmet>
        <title>
          {category ? heading + ' · ' : ''}ihavesomework — Everyday tools, less
          effort
        </title>
        <meta
          name="description"
          content="Calculate, convert, and get things done. Free browser-based tools for numbers, images, PDFs, text, and more. Your files stay on your device."
        />
      </Helmet>
      <div className="workspace-shell">
        <main id="main-content" className="workspace-main" tabIndex={-1}>
          {showHero && (
            <section className="workspace-hero">
              <span className="hero-orbit orbit-one" aria-hidden="true">
                ÷
              </span>
              <span className="hero-orbit orbit-two" aria-hidden="true">
                ↔
              </span>
              <span className="eyebrow">A LITTLE HELP FOR YOUR EVERYDAY</span>
              <h1>
                What will you get <br className="mobile-break" />{' '}
                <span>done today?</span>
              </h1>
              <p>
                Calculate, convert, and create. Your favorite tools, all in one
                happy place.
              </p>
              {searchField}
              <div className="hero-benefits">
                <span>✓ Free to use</span>
                <span>✓ No sign-up</span>
                <span>✓ Files stay on your device</span>
              </div>
            </section>
          )}
          <nav
            className="category-shortcuts"
            aria-label="Explore tool categories"
          >
            {[
              'number',
              'converters',
              'pdf',
              'image-generic',
              'string',
              'time',
              'career',
              'json'
            ].map((type, index) => {
              const item = categories.find((item) => item.type === type);
              if (!item) return null;
              const labels = [
                'Calculators',
                'Converters',
                'PDF tools',
                'Image tools',
                'Text tools',
                'Date & time',
                'Career tools',
                'Developer tools'
              ];
              return (
                <Link
                  key={type}
                  to={'/categories/' + type}
                  className={
                    'category-shortcut shortcut-' +
                    index +
                    (category === type ? ' active' : '')
                  }
                  aria-current={category === type ? 'page' : undefined}
                >
                  <span>
                    <Icon icon={item.icon} width={28} />
                  </span>
                  <strong>{labels[index]}</strong>
                </Link>
              );
            })}
          </nav>
          {(category || view === 'saved') && (
            <section className="category-heading">
              <Link to="/">Workspace /</Link>
              <span className="eyebrow">
                {view === 'saved'
                  ? 'YOUR PERSONAL SHORTLIST'
                  : 'A TOOL FOR THE TASK'}
              </span>
              <h1>{heading}</h1>
              <p>
                {currentCategory?.description ||
                  (view === 'saved'
                    ? 'Your go-to tools, right where you need them. Saved on this browser.'
                    : 'Choose a category above to find your next tool.')}
              </p>
            </section>
          )}
          <section
            id="tools"
            className="tool-library"
            aria-label="Tool library"
          >
            <div className="library-heading">
              <div>
                <span className="eyebrow">THE TOOLBOX</span>
                <h2>{heading}</h2>
                <p>
                  {query
                    ? results.length + ' tools match “' + query + '”'
                    : 'Good tools. One place. Nothing in your way.'}
                </p>
              </div>
              {!category && (
                <div className="library-tabs" aria-label="Library view">
                  {[
                    ['featured', 'Explore'],
                    ['all', 'All tools'],
                    ['saved', 'Saved']
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={view === key}
                      className={view === key ? 'active' : ''}
                      onClick={() => {
                        const next = new URLSearchParams(params);
                        next.set('view', key);
                        setParams(next, { preventScrollReset: true });
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {!showHero && searchField}
            {!query && !category && view !== 'saved' && (
              <div className="suggested-searches">
                <span>Try:</span>
                {['resume', 'PDF', 'image', 'sum', 'JSON', 'date'].map(
                  (term) => (
                    <button
                      type="button"
                      key={term}
                      onClick={() => updateSearch(term)}
                    >
                      {term}
                    </button>
                  )
                )}{' '}
              </div>
            )}
            <div className="category-filter">
              <label htmlFor="category-filter">Browse</label>
              <select
                id="category-filter"
                value={category || ''}
                onChange={(e) =>
                  navigate(
                    e.target.value
                      ? '/categories/' + e.target.value
                      : '/?view=all#tools'
                  )
                }
              >
                <option value="">All categories</option>
                {categories.map((item) => (
                  <option key={item.type} value={item.type}>
                    {item.rawTitle} ({item.tools.length})
                  </option>
                ))}
              </select>
            </div>
            <div className="results-summary" aria-live="polite">
              <span>
                {results.length} {view === 'saved' ? 'saved ' : ''}tools
                {category ? ' in this category' : ' at your fingertips'}
              </span>
              <span>Made for your everyday</span>
            </div>
            {results.length ? (
              <div className="tool-grid">
                {results.slice(0, limit).map((tool) => (
                  <ToolCard
                    key={tool.path}
                    title={t(tool.name)}
                    description={t(tool.shortDescription)}
                    link={'/' + tool.path}
                    icon={tool.icon}
                  />
                ))}
              </div>
            ) : (
              <div className="empty-state">
                <Search sx={{ fontSize: 38 }} />
                <h3>
                  {view === 'saved' && !query
                    ? 'Make this space your own'
                    : 'No tools found'}
                </h3>
                <p>
                  {view === 'saved' && !query
                    ? 'Tap the bookmark on any tool to keep it here for next time.'
                    : 'Try a shorter search, like “image”, “PDF”, or “number”.'}
                </p>
                <Button
                  component={Link}
                  to="/?view=all#tools"
                  variant="outlined"
                >
                  Explore all tools
                </Button>
              </div>
            )}
            {results.length > limit && (
              <div className="load-more">
                <Button
                  variant="outlined"
                  onClick={() => setLimit((value) => value + 24)}
                >
                  Show more tools{' '}
                  <span className="remaining-count">
                    {results.length - limit} more
                  </span>
                </Button>
              </div>
            )}
          </section>
          {!category && view !== 'saved' && !query && (
            <section className="quick-workspace">
              <div>
                <span className="eyebrow">SKIP THE EXTRA STEP</span>
                <h2>
                  Small task? <br />
                  Meet your shortcut.
                </h2>
                <p>
                  From meters to miles or Celsius to Fahrenheit. Get an answer
                  right here, right now.
                </p>
                <span className="quick-decoration" aria-hidden="true">
                  cm <b>↔</b> in
                </span>
              </div>
              <QuickConverter />
            </section>
          )}
          <div className="privacy-banner">
            <span className="privacy-icon">
              <LockOutlined />
            </span>
            <div>
              <h3>Your files. Your browser. Your business.</h3>
              <p>
                All calculations and conversions happen on your device. A little
                less to worry about.
              </p>
            </div>
            <span className="privacy-tag">PRIVATE BY DESIGN</span>
          </div>
          <footer className="site-footer">
            <span>
              ihavesomework<span className="brand-dot">.</span>
            </span>
            <p>A calmer way to get the little things done.</p>
            <a href="#main-content">Back to top ↑</a>
          </footer>
        </main>
      </div>
    </>
  );
}
