import { Icon, IconifyIcon } from '@iconify/react';
import { IconButton, Tooltip } from '@mui/material';
import BookmarkBorder from '@mui/icons-material/BookmarkBorder';
import Bookmark from '@mui/icons-material/Bookmark';
import LockOutlined from '@mui/icons-material/LockOutlined';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getToolsByCategory } from '@tools/index';
import { isBookmarked, toggleBookmarked } from '@utils/bookmark';
import ToolBreadcrumb from './ToolBreadcrumb';
export default function ToolHeader({
  icon,
  title,
  description,
  type,
  path
}: {
  icon?: IconifyIcon | string;
  title: string;
  description: string;
  type: string;
  path: string;
}) {
  const { t } = useTranslation();
  const [saved, setSaved] = useState(() => isBookmarked(path));
  useEffect(() => {
    const update = () => setSaved(isBookmarked(path));
    update();
    window.addEventListener('bookmarks-changed', update);
    return () => window.removeEventListener('bookmarks-changed', update);
  }, [path]);
  return (
    <header className="tool-page-header">
      <ToolBreadcrumb
        items={[
          { title: 'Workspace', link: '/' },
          {
            title:
              getToolsByCategory([], t).find((item) => item.type === type)
                ?.rawTitle || type,
            link: '/categories/' + type
          },
          { title }
        ]}
      />
      <div className="tool-heading-row">
        {icon && (
          <span className="tool-icon">
            <Icon icon={icon} width={28} />
          </span>
        )}
        <h1>{title}</h1>
        <Tooltip title={saved ? 'Remove from saved' : 'Save tool'}>
          <IconButton
            aria-label={saved ? 'Unsave tool' : 'Save tool'}
            aria-pressed={saved}
            onClick={() => {
              toggleBookmarked(path);
              setSaved(isBookmarked(path));
            }}
          >
            {saved ? <Bookmark /> : <BookmarkBorder />}
          </IconButton>
        </Tooltip>
      </div>
      <p>{description}</p>
      <span className="tool-local-note">
        <LockOutlined sx={{ fontSize: 14 }} /> Runs in your browser · Your input
        stays on your device
      </span>
    </header>
  );
}
