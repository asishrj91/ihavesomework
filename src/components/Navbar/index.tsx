import { IconButton, MenuItem, Select, Tooltip } from '@mui/material';
import DarkModeOutlined from '@mui/icons-material/DarkModeOutlined';
import LightModeOutlined from '@mui/icons-material/LightModeOutlined';
import Contrast from '@mui/icons-material/Contrast';
import { NavLink, Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Mode } from '../App';
import Brand from '../Brand';
const languages = [
  ['en', 'English'],
  ['de', 'Deutsch'],
  ['es', 'Español'],
  ['fr', 'Français'],
  ['pt', 'Português'],
  ['ja', '日本語'],
  ['hi', 'हिंदी'],
  ['nl', 'Nederlands'],
  ['ru', 'Русский'],
  ['uk', 'Українська'],
  ['zh', '中文']
];
export default function Navbar({
  mode,
  onChangeMode
}: {
  mode: Mode;
  onChangeMode: () => void;
}) {
  const { i18n } = useTranslation();
  const location = useLocation();
  const savedView =
    location.pathname === '/' &&
    new URLSearchParams(location.search).get('view') === 'saved';
  return (
    <header className="site-header">
      <div className="nav-inner">
        <Brand />
        <nav className="top-nav" aria-label="Main navigation">
          <NavLink
            to="/"
            end
            className={({ isActive }) =>
              isActive && !savedView ? 'active' : ''
            }
          >
            Workspace
          </NavLink>
          <NavLink to="/categories/number">Calculators</NavLink>
          <NavLink to="/categories/converters">Converters</NavLink>
          <Link
            to="/?view=saved#tools"
            className={savedView ? 'active' : ''}
            aria-current={savedView ? 'page' : undefined}
          >
            Saved tools
          </Link>
        </nav>
        <div className="nav-actions">
          <Select
            size="small"
            value={i18n.resolvedLanguage || 'en'}
            inputProps={{ 'aria-label': 'Language' }}
            onChange={(event) => {
              void i18n.changeLanguage(event.target.value);
              localStorage.setItem('lang', event.target.value);
            }}
            sx={{ fontSize: 12, '& fieldset': { border: 0 }, maxWidth: 112 }}
          >
            {languages.map(([code, label]) => (
              <MenuItem key={code} value={code}>
                {label}
              </MenuItem>
            ))}
          </Select>
          <Tooltip title={'Theme: ' + mode}>
            <IconButton
              aria-label={'Change theme, currently ' + mode}
              onClick={onChangeMode}
            >
              {mode === 'dark' ? (
                <DarkModeOutlined fontSize="small" />
              ) : mode === 'light' ? (
                <LightModeOutlined fontSize="small" />
              ) : (
                <Contrast fontSize="small" />
              )}
            </IconButton>
          </Tooltip>
          <span className="local-badge">
            <span /> On your device
          </span>
        </div>
      </div>
    </header>
  );
}
