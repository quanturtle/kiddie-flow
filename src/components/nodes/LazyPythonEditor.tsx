import React from 'react';
import CodeEditor from '@uiw/react-textarea-code-editor/nohighlight';
import rehypePrismGenerator from 'rehype-prism-plus/generator';
import { refractor } from 'refractor/lib/core.js';
import python from 'refractor/lang/python.js';

refractor.register(python);
const rehypePython = rehypePrismGenerator(refractor);
const REHYPE_PLUGINS = [[rehypePython, { ignoreMissing: true }]];

export interface LazyPythonEditorProps {
  value: string;
  onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
  onBlur: () => void;
  onRunShortcut: () => void;
}

export default function LazyPythonEditor({
  value,
  onChange,
  onBlur,
  onRunShortcut,
}: LazyPythonEditorProps) {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      onRunShortcut();
    }
  };

  return (
    <CodeEditor
      value={value}
      language="python"
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      rehypePlugins={REHYPE_PLUGINS as any}
      onChange={onChange}
      onBlur={onBlur}
      onKeyDown={handleKeyDown}
      placeholder={'def node_name(input_1: str) -> str:\n    return result'}
      padding={12}
      data-color-mode="light"
      style={{
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
        fontSize: 13,
        backgroundColor: 'transparent',
        minHeight: '100%',
      }}
    />
  );
}
