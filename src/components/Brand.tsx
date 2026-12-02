import { Link } from 'react-router-dom';
export default function Brand() {
  return (
    <Link to="/" className="brand" aria-label="ihavesomework home">
      <img src="/logo.svg" width="36" height="36" alt="" />
      <span>
        ihavesome<span className="brand-work">work</span>
        <span className="brand-dot">.</span>
      </span>
    </Link>
  );
}
