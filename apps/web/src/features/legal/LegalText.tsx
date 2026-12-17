import { Fragment, type ReactNode } from 'react';
import { parseMarkdown, type Block, type Inline } from './markdown';

const inline = (nodes: readonly Inline[]): ReactNode =>
  nodes.map((node, index) => {
    switch (node.type) {
      case 'text':
        return <Fragment key={index}>{node.text}</Fragment>;
      case 'code':
        return (
          <code key={index} className="type-mono-md">
            {node.text}
          </code>
        );
      case 'strong':
        return (
          <strong key={index} className="font-semibold">
            {inline(node.children)}
          </strong>
        );
      case 'em':
        return <em key={index}>{inline(node.children)}</em>;
      case 'link':
        return (
          <a
            key={index}
            href={node.href}
            className="text-link underline underline-offset-4"
            {...(/^https?:/.test(node.href) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
          >
            {inline(node.children)}
          </a>
        );
    }
  });

const HEADING = { 1: 'mt-10 type-title-lg', 2: 'mt-8 type-title-lg', 3: 'mt-6 type-title-md' } as const;

function block(item: Block, key: number): ReactNode {
  switch (item.type) {
    case 'heading': {
      // The page or the sheet has the first heading.
      const Tag = item.level === 3 ? 'h3' : 'h2';
      return (
        <Tag key={key} className={HEADING[item.level]}>
          {inline(item.children)}
        </Tag>
      );
    }
    case 'paragraph':
      return (
        <p key={key} className="mt-4">
          {inline(item.children)}
        </p>
      );
    case 'quote':
      return (
        <blockquote key={key} className="mt-4 rounded-card bg-surface-2 p-4 text-fg-muted">
          {inline(item.children)}
        </blockquote>
      );
    case 'list': {
      const items = item.items.map((children, index) => (
        <li key={index} className="mt-2 ps-1">
          {inline(children)}
        </li>
      ));
      return item.ordered ? (
        <ol key={key} start={item.start} className="mt-4 list-decimal ps-6">
          {items}
        </ol>
      ) : (
        <ul key={key} className="mt-4 list-disc ps-6">
          {items}
        </ul>
      );
    }
    case 'table':
      return (
        // Wide tables scroll inside themselves, so the page never moves sideways.
        <div key={key} className="mt-4 overflow-x-auto" tabIndex={0} role="group">
          <table className="w-full min-w-120 border-collapse text-start text-body-sm">
            <thead>
              <tr>
                {item.head.map((cell, index) => (
                  <th key={index} scope="col" className="border-b border-line py-2 pe-4 text-start">
                    {inline(cell)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {item.rows.map((row, index) => (
                <tr key={index}>
                  {row.map((cell, column) => (
                    <td key={column} className="border-b border-line-subtle py-2 pe-4 align-top">
                      {inline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'rule':
      return <hr key={key} className="mt-8 border-line-subtle" />;
  }
}

/** A legal text. `lang` is the language it was written in, which is English when no translation is approved yet. */
export function LegalText({ markdown, lang }: { markdown: string; lang: string }) {
  return (
    <div lang={lang} dir="auto" className="text-body-md *:first:mt-0">
      {parseMarkdown(markdown).map(block)}
    </div>
  );
}
