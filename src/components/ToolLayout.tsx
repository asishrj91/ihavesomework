import { ReactNode } from 'react';
import { Helmet } from 'react-helmet';
import { IconifyIcon } from '@iconify/react';
import { useTranslation } from 'react-i18next';
import ToolHeader from './ToolHeader';
import AllTools from './allTools/AllTools';
import { getToolsByCategory } from '@tools/index';
import { ToolCategory } from '@tools/defineTool';
import { FullI18nKey, validNamespaces } from '../i18n';
export default function ToolLayout({
  children,
  icon,
  i18n,
  type,
  fullPath
}: {
  icon?: IconifyIcon | string;
  type: ToolCategory;
  fullPath: string;
  children: ReactNode;
  i18n?: {
    name: FullI18nKey;
    description: FullI18nKey;
    shortDescription: FullI18nKey;
  };
}) {
  const { t } = useTranslation(validNamespaces);
  const title = i18n ? t(i18n.name) : 'Tool';
  const description = i18n ? t(i18n.description) : '';
  const related = (
    getToolsByCategory([], t).find((item) => item.type === type)?.tools || []
  )
    .filter((tool) => tool.path !== fullPath)
    .slice(0, 6)
    .map((tool) => ({
      title: tool.name,
      description: tool.shortDescription,
      link: '/' + tool.path,
      icon: tool.icon
    }));
  return (
    <main id="main-content" className="tool-page" tabIndex={-1}>
      <Helmet>
        <title>{title} · ihavesomework</title>
        <meta name="description" content={description} />
      </Helmet>
      <ToolHeader
        title={title}
        description={description}
        icon={icon}
        type={type}
        path={fullPath}
      />
      <div className="tool-surface">{children}</div>
      <AllTools title="Keep the good work going" toolCards={related} />
    </main>
  );
}
