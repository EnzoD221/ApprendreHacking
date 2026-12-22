import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/** Rendu Markdown des cours et notes. Le HTML brut est ignoré (pas de rehype-raw) : aucun script injecté. */
export function Markdown({ children }: { children: string }) {
  return (
    <div className="prose-mjh">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{children}</ReactMarkdown>
    </div>
  );
}
