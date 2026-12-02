import { Link } from 'react-router-dom';
import { Icon } from '@iconify/react';
import { IconButton, Tooltip } from '@mui/material';
import ArrowOutward from '@mui/icons-material/ArrowOutward';
import BookmarkBorder from '@mui/icons-material/BookmarkBorder';
import Bookmark from '@mui/icons-material/Bookmark';
import { useEffect, useState } from 'react';
import { isBookmarked, toggleBookmarked } from '@utils/bookmark';
import { ToolCardProps } from './AllTools';
export default function ToolCard({
  title,
  description,
  link,
  icon
}: ToolCardProps) {
  const path = link.replace(/^\//, '');
  const [saved, setSaved] = useState(() => isBookmarked(path));
  useEffect(() => {
    const update = () => setSaved(isBookmarked(path));
    window.addEventListener('bookmarks-changed', update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener('bookmarks-changed', update);
      window.removeEventListener('storage', update);
    };
  }, [path]);
  return (
    <article className="tool-card">
      <div className="tool-card-top">
        <span className="tool-icon">
          <Icon icon={icon} width={24} />
        </span>
        <Tooltip title={saved ? 'Remove from saved' : 'Save tool'}>
          <IconButton
            size="small"
            aria-label={(saved ? 'Unsave ' : 'Save ') + title}
            aria-pressed={saved}
            onClick={() => {
              toggleBookmarked(path);
              setSaved(isBookmarked(path));
            }}
          >
            {saved ? (
              <Bookmark fontSize="small" />
            ) : (
              <BookmarkBorder fontSize="small" />
            )}
          </IconButton>
        </Tooltip>
      </div>
      <Link to={link} className="tool-card-link">
        <h3>{title}</h3>
        <p>{description}</p>
        <span className="open-tool">
          Open tool <ArrowOutward sx={{ fontSize: 16 }} />
        </span>
      </Link>
    </article>
  );
}
