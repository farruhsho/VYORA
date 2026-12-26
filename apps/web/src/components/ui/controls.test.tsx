import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LOCALES } from '@/i18n/locales';
import { renderApp } from '../../../test/render';
import { Checkbox, Switch } from './Choice';
import { DataTable, RESTRICTED, type Column } from './DataTable';
import { EmptyState, type EmptyStateVariant } from './EmptyState';
import { focusFirstError, FormField } from './FormField';
import { Input } from './Input';
import { LanguagePicker } from './LanguagePicker';
import { LoadMore } from './Pagination';
import { SearchBar } from './SearchBar';
import { Select, type SelectOption } from './Select';
import { StatCard } from './StatCard';
import { Tabs } from './Tabs';

const TABS = [
  { id: 'a', label: 'Alpha' },
  { id: 'b', label: 'Beta', disabled: true },
  { id: 'c', label: 'Gamma' },
];

describe('Tabs', () => {
  function Example() {
    const [value, setValue] = useState('a');
    return (
      <Tabs label="Letters" items={TABS} value={value} onChange={setValue}>
        Panel {value}
      </Tabs>
    );
  }
  const selected = () => screen.getByRole('tab', { selected: true }).textContent;

  it('moves with arrows, Home and End, past a disabled tab', () => {
    renderApp(<Example />);
    const list = screen.getByRole('tablist', { name: 'Letters' });
    fireEvent.keyDown(list, { key: 'ArrowRight' });
    expect(selected()).toBe('Gamma');
    expect(screen.getByRole('tab', { name: 'Gamma' })).toHaveFocus();
    expect(screen.getByRole('tabpanel', { name: 'Gamma' })).toHaveTextContent('Panel c');
    fireEvent.keyDown(list, { key: 'Home' });
    expect(selected()).toBe('Alpha');
    fireEvent.keyDown(list, { key: 'End' });
    expect(selected()).toBe('Gamma');
    // One stop for the Tab key.
    expect(screen.getAllByRole('tab').filter((tab) => tab.tabIndex === 0)).toHaveLength(1);
  });
  it('turns the arrows around from right to left', () => {
    renderApp(
      <div style={{ direction: 'rtl' }}>
        <Example />
      </div>,
      'ar',
    );
    fireEvent.keyDown(screen.getByRole('tablist'), { key: 'ArrowLeft' });
    expect(selected()).toBe('Gamma');
  });
  it('is a navigation when the tabs are links', () => {
    renderApp(<Tabs label="Pages" value="x" items={[{ id: 'x', label: 'X', href: '/x' }]} />);
    const nav = screen.getByRole('navigation', { name: 'Pages' });
    expect(within(nav).getByRole('link', { name: 'X' })).toHaveAttribute('aria-current', 'page');
  });
});

describe('a row of tabs wider than the screen', () => {
  const box = (left: number, right: number, top: number) =>
    ({ left, right, width: right - left, top, bottom: top + 40, height: 40 }) as DOMRect;
  /** The third tab lies outside a strip of 300 px; the strip itself stands at `top`. */
  function row(top: number) {
    const scrollBy = vi.fn();
    const place = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      if (this.getAttribute('role') === 'tablist') return box(0, 300, top);
      return this.getAttribute('aria-selected') === 'true' ? box(400, 500, top) : box(0, 100, top);
    });
    const wide = vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(500);
    const seen = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(300);
    Element.prototype.scrollBy = scrollBy;
    renderApp(<Tabs label="Letters" value="c" items={TABS} onChange={() => {}} />);
    [place, wide, seen].forEach((spy) => spy.mockRestore());
    return scrollBy;
  }
  it.each([
    ['on the screen', 100],
    ['below the edge of the screen', 5000],
  ])('shows the chosen tab when the row is %s, and never moves the page', (_where, top) => {
    const page = vi.fn();
    Element.prototype.scrollIntoView = page;
    // Its middle (450) comes to the middle of the strip (150).
    expect(row(top)).toHaveBeenCalledWith({ left: 300 });
    expect(page).not.toHaveBeenCalled();
  });
});

describe('Select', () => {
  const OPTIONS: SelectOption[] = [
    { value: 'mystery', label: 'Mystery' },
    { value: 'romance', label: 'Romance', disabled: true },
    { value: 'drama', label: 'Drama' },
  ];
  function Example({ onChange, ...props }: { onChange: (value: string) => void; searchable?: boolean }) {
    const [value, setValue] = useState('');
    const change = (next: string) => {
      setValue(next);
      onChange(next);
    };
    return (
      <FormField label="Genre" error="Genre: choose one.">
        <Select options={OPTIONS} value={value} onChange={change} {...props} />
      </FormField>
    );
  }
  const keys = (element: HTMLElement, ...names: string[]) =>
    names.forEach((key) => fireEvent.keyDown(element, { key }));

  it('stays a target of 44 when dense', () => {
    renderApp(<Select options={OPTIONS} value="" onChange={() => {}} ariaLabel="Genre" dense />);
    const frame = screen.getByRole('combobox', { name: 'Genre' }).parentElement!;
    expect(frame).toHaveClass('min-h-11');
    expect(frame).not.toHaveClass('min-h-9');
  });
  it('works by keyboard alone and skips disabled options', () => {
    const onChange = vi.fn();
    renderApp(<Example onChange={onChange} />);
    const box = screen.getByRole('combobox', { name: 'Genre' });
    expect(box).toBeInvalid();
    expect(box).toHaveAccessibleDescription(/choose one/);
    keys(box, 'Enter', 'ArrowDown');
    expect(box).toHaveAttribute('aria-expanded', 'true');
    const active = document.getElementById(box.getAttribute('aria-activedescendant')!);
    expect(active).toHaveTextContent('Drama');
    keys(box, 'Enter');
    expect(onChange).toHaveBeenCalledExactlyOnceWith('drama');
    expect(box).toHaveAttribute('aria-expanded', 'false');
  });
  it('jumps to the typed letter and closes with Escape only', () => {
    const onChange = vi.fn();
    const outer = vi.fn();
    renderApp(
      <div onKeyDown={(event) => outer(event.key)}>
        <Example onChange={onChange} />
      </div>,
    );
    const box = screen.getByRole('combobox');
    keys(box, 'd');
    expect(onChange).toHaveBeenLastCalledWith('drama');
    keys(box, 'Enter', 'Escape');
    expect(box).toHaveAttribute('aria-expanded', 'false');
    expect(outer).not.toHaveBeenCalledWith('Escape');
  });
  it('searches without regard to case and accents', () => {
    renderApp(
      <Select
        ariaLabel="City"
        searchable
        options={[
          { value: '1', label: 'Málaga' },
          { value: '2', label: 'Osh' },
        ]}
        value=""
        onChange={() => {}}
      />,
    );
    const box = screen.getByRole('combobox', { name: 'City' });
    fireEvent.click(box);
    fireEvent.change(box, { target: { value: 'MALA' } });
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Málaga']);
    fireEvent.change(box, { target: { value: 'zzz' } });
    expect(screen.getByText('Nothing matches')).toBeVisible();
  });
});

describe('DataTable', () => {
  interface Row {
    id: string;
    name: string;
    revenue: string | null;
  }
  const ROWS: Row[] = [
    { id: '1', name: 'Ash', revenue: '10' },
    { id: '2', name: 'Lantern', revenue: null },
  ];
  const COLUMNS: Column<Row>[] = [
    { id: 'name', header: 'Name', cell: (row) => row.name, sortKey: 'name' },
    { id: 'revenue', header: 'Revenue', cell: (row) => row.revenue ?? RESTRICTED, align: 'end' },
    { id: 'note', header: 'Note', cell: () => null },
  ];
  const props = {
    caption: 'Series',
    columns: COLUMNS,
    rowKey: (row: Row) => row.id,
    rowLabel: (row: Row) => row.name,
    empty: { title: 'Nothing yet', body: 'Rows appear here.' },
  };

  it('leaves the facts of a wide screen out on a laptop, head and cells', () => {
    renderApp(
      <DataTable
        {...props}
        rows={ROWS}
        columns={[...props.columns, { id: 'extra', header: 'Extra', wide: true, cell: () => 'more' }]}
      />,
    );
    const hidden = [screen.getByRole('columnheader', { name: 'Extra' })];
    hidden.push(...screen.getAllByRole('cell', { name: 'more' }));
    expect(hidden).toHaveLength(ROWS.length + 1);
    for (const cell of hidden) expect(cell).toHaveClass('max-xl:hidden');
  });

  it('sorts through its header and says the direction', () => {
    const onSortChange = vi.fn();
    renderApp(<DataTable {...props} rows={ROWS} sort="-name" onSortChange={onSortChange} />);
    expect(screen.getByRole('columnheader', { name: 'Name' })).toHaveAttribute('aria-sort', 'descending');
    fireEvent.click(screen.getByRole('button', { name: 'Name' }));
    expect(onSortChange).toHaveBeenCalledWith('name');
  });
  it('tells a value that the person may not see from one that does not exist', () => {
    renderApp(<DataTable {...props} rows={ROWS} />);
    expect(screen.getAllByRole('cell', { name: 'Restricted' })).toHaveLength(1);
    expect(screen.getAllByRole('cell', { name: 'None' })).toHaveLength(ROWS.length);
  });
  it('selects rows, all of them, and shows the bulk actions', () => {
    function Example() {
      const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
      return (
        <DataTable
          {...props}
          rows={ROWS}
          selected={selected}
          onSelectedChange={setSelected}
          bulkActions={[{ label: 'Archive' }]}
        />
      );
    }
    renderApp(<Example />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Ash' }));
    const all = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Select all rows' });
    expect(all.indeterminate).toBe(true);
    fireEvent.click(all);
    expect(screen.getByText('2 selected')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.queryByRole('button', { name: 'Archive' })).toBeNull();
  });
  it('opens a row with a real button, and has loading, empty and error states', async () => {
    const onRowOpen = vi.fn();
    const onRetry = vi.fn();
    const view = renderApp(<DataTable {...props} rows={ROWS} onRowOpen={onRowOpen} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open Ash' }));
    expect(onRowOpen).toHaveBeenCalledWith(ROWS[0]);
    view.rerender(<DataTable {...props} rows={undefined} loading />);
    expect(await screen.findByText('Loading')).toBeInTheDocument();
    view.rerender(<DataTable {...props} rows={[]} />);
    expect(screen.getByText('Nothing yet')).toBeVisible();
    view.rerender(<DataTable {...props} rows={undefined} error={new Error('x')} onRetry={onRetry} />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
  });
  // jsdom has no layout: the classes are the sizes. 44 px is the smallest target (QUALITY_BAR 2).
  it('gives the open and the sort buttons a target of 44 that keeps the height of the row', () => {
    const view = renderApp(
      <DataTable {...props} rows={ROWS} onRowOpen={() => {}} sort="name" onSortChange={() => {}} />,
    );
    const open = screen.getByRole('button', { name: 'Open Ash' });
    expect(open).toHaveClass('min-h-11', 'w-full', '-my-1');
    expect(open.closest('th')).toHaveClass('h-13', 'py-2');
    expect(screen.getByRole('button', { name: 'Name' })).toHaveClass('min-h-11');
    view.rerender(<DataTable {...props} rows={ROWS} onRowOpen={() => {}} density="compact" />);
    const compact = screen.getByRole('button', { name: 'Open Ash' });
    expect(compact).toHaveClass('min-h-11', '-my-2');
    expect(compact.closest('th')).toHaveClass('h-9', 'py-1');
  });
  it('names a phone card by what it shows, so a screen reader hears its badges too', () => {
    const matchMedia = vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: true,
          media: query,
          onchange: null,
          addEventListener: () => {},
          removeEventListener: () => {},
          addListener: () => {},
          removeListener: () => {},
          dispatchEvent: () => false,
        }) as MediaQueryList,
    );
    try {
      const onRowOpen = vi.fn();
      renderApp(
        <DataTable
          {...props}
          rows={ROWS}
          onRowOpen={onRowOpen}
          renderCard={(row) => (
            <span>
              {row.name} <span>Overdue</span>
            </span>
          )}
        />,
      );
      expect(screen.queryByRole('table')).toBeNull();
      const card = screen.getByRole('button', { name: 'Ash Overdue' });
      expect(card).not.toHaveAttribute('aria-label');
      fireEvent.click(card);
      expect(onRowOpen).toHaveBeenCalledWith(ROWS[0]);
    } finally {
      matchMedia.mockRestore();
    }
  });
});

describe('fields', () => {
  it('ties the label, the helper and the error to the control', async () => {
    renderApp(
      <form data-testid="form">
        <FormField label="Name">
          <Input value="ok" onChange={() => {}} />
        </FormField>
        <FormField label="Email" helper="We never share it." error="Email: enter an address." required>
          <Input type="email" value="x" onChange={() => {}} />
        </FormField>
      </form>,
    );
    const email = screen.getByRole('textbox', { name: 'Email' });
    expect(email).toBeInvalid();
    expect(email).toBeRequired();
    expect(email).toHaveAccessibleDescription('We never share it. Email: enter an address.');
    focusFirstError(screen.getByTestId('form') as HTMLFormElement);
    await waitFor(() => expect(email).toHaveFocus());
  });
  it('shows a password on request and never blocks a password manager', () => {
    renderApp(
      <FormField label="Password">
        <Input type="password" autoComplete="current-password" value="secret" onChange={() => {}} />
      </FormField>,
    );
    const input = screen.getByLabelText('Password');
    expect(input).toHaveAttribute('autocomplete', 'current-password');
    expect(input).toHaveAttribute('type', 'password');
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(input).toHaveAttribute('type', 'text');
  });
  it('gives switches and checkboxes a name and a description', () => {
    const onChange = vi.fn();
    renderApp(
      <>
        <Switch label="Auto-unlock" description="Uses coins." checked={false} onChange={onChange} />
        <Checkbox label="I agree" checked={false} onChange={onChange} />
      </>,
    );
    const toggle = screen.getByRole('switch', { name: 'Auto-unlock' });
    expect(toggle).toHaveAccessibleDescription('Uses coins.');
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole('checkbox', { name: 'I agree' }));
    expect(onChange.mock.calls).toEqual([[true], [true]]);
  });
  it('offers every language in its own name and script', () => {
    const onChange = vi.fn();
    renderApp(
      <LanguagePicker
        label="Choose language"
        value="ru"
        options={LOCALES.map(({ code, endonym }) => ({ value: code, label: endonym, lang: code }))}
        onChange={onChange}
      />,
    );
    expect(screen.getByText('العربية').closest('[lang]')).toHaveAttribute('lang', 'ar');
    expect(screen.getByRole('radio', { name: 'Русский' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: '日本語' }));
    expect(onChange).toHaveBeenCalledWith('ja');
  });
});

describe('SearchBar', () => {
  afterEach(() => vi.useRealTimers());
  it('waits for a pause in typing, and not for Enter or clear', () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    renderApp(<SearchBar value="" onChange={onChange} placeholder="Search series" />);
    const input = screen.getByRole('searchbox', { name: 'Search series' });
    fireEvent.change(input, { target: { value: 'a' } });
    fireEvent.change(input, { target: { value: 'as' } });
    act(() => vi.advanceTimersByTime(249));
    expect(onChange).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onChange.mock.calls).toEqual([['as']]);
    fireEvent.change(input, { target: { value: 'ash' } });
    fireEvent.submit(screen.getByRole('search'));
    expect(onChange).toHaveBeenLastCalledWith('ash');
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onChange).toHaveBeenLastCalledWith('');
    expect(input).toHaveFocus();
    act(() => vi.advanceTimersByTime(1000));
    expect(onChange).toHaveBeenCalledTimes(3);
  });
  it('is a target of 44 also as the filter of a table', () => {
    const view = renderApp(<SearchBar value="" onChange={() => {}} placeholder="Search" variant="filter" />);
    expect(screen.getByRole('search')).toHaveClass('h-11');
    view.rerender(<SearchBar value="" onChange={() => {}} placeholder="Search" />);
    expect(screen.getByRole('search')).toHaveClass('h-12');
  });
  it('takes over a new value of its owner, but not its own older one', () => {
    vi.useFakeTimers();
    const view = renderApp(<SearchBar value="" onChange={() => {}} placeholder="Search" />);
    const input = screen.getByRole('searchbox');
    const give = (value: string) =>
      view.rerender(<SearchBar value={value} onChange={() => {}} placeholder="Search" />);
    fireEvent.change(input, { target: { value: 'as' } });
    act(() => vi.advanceTimersByTime(250));
    fireEvent.change(input, { target: { value: 'ash' } });
    give('as');
    expect(input).toHaveValue('ash');
    give('lantern');
    expect(input).toHaveValue('lantern');
  });
});

it('LoadMore announces how many items arrived', () => {
  const props = { hasMore: true, onLoadMore: () => {}, loading: false };
  const view = renderApp(<LoadMore {...props} loadedCount={20} />);
  expect(screen.queryByText(/more loaded/)).toBeNull();
  view.rerender(<LoadMore {...props} loadedCount={32} />);
  expect(screen.getByText('12 more loaded')).toHaveAttribute('role', 'status');
});

it('StatCard says in words what colours and arrows mean, and marks test data', () => {
  renderApp(
    <StatCard
      label="Errors"
      value="2.1%"
      status="warning"
      testData
      delta={{ value: '+3%', direction: 'up', goodWhen: 'down', period: 'last week' }}
    />,
  );
  for (const text of ['Needs attention', 'up', 'compared with last week', 'Includes test data']) {
    expect(screen.getByText(text)).toBeInTheDocument();
  }
});

describe('EmptyState', () => {
  it.each<[EmptyStateVariant, boolean]>([
    ['first-use', true],
    ['no-results', true],
    ['cleared', true],
    ['offline', true],
    ['error', false],
    ['permission', false],
  ])('%s: the only way on is primary: %s', (variant, primary) => {
    renderApp(
      <EmptyState
        variant={variant}
        title="Nothing here"
        body="Try another filter."
        action={{ label: 'Show all', onClick: () => {} }}
        secondaryAction={{ label: 'Back', onClick: () => {} }}
      />,
    );
    const isPrimary = (name: string) =>
      screen.getByRole('button', { name }).className.includes('--vy-button-primary-bg');
    expect(isPrimary('Show all')).toBe(primary);
    expect(isPrimary('Back')).toBe(false);
  });
});
