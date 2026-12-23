import { PROMPT_SUFFIX } from '@platform/contracts/dist/video-studio';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { json, stubApi } from '../../../test/network';
import { Composer } from './Composer';
import { sessionDraft } from './draft';
import {
  PICTURE_ID,
  PROJECT_ID,
  falOption,
  modelOptions,
  option,
  paidEstimate,
  picture,
  renderStudio,
  uploadAnswer,
} from './testing';

const sandbox = { kind: 'sandbox' as const, projectId: PROJECT_ID };
const generate = () => screen.getByTestId('studio-generate');
const estimates = (calls: { route: string; body: unknown }[]) =>
  calls.filter(({ route }) => route === 'POST /api/v1/ai/estimates').map(({ body }) => JSON.stringify(body));

/** `status` is what the check of the server says now. */
function api(server: { status: string }) {
  return stubApi(({ route }) => {
    if (route.startsWith('GET /api/v1/ai/models')) return json(modelOptions([option(), falOption()]));
    if (route === 'POST /api/v1/ai/estimates') return json(paidEstimate());
    if (route === `GET /api/v1/media/assets/${PICTURE_ID}`) return json(picture(server.status));
    return uploadAnswer(route);
  });
}

async function chooseHappyWan() {
  await waitFor(() => expect(generate()).toBeInTheDocument());
  fireEvent.click(screen.getByTestId('studio-model-picker'));
  const group = await screen.findByTestId('studio-model-group-cloud');
  fireEvent.click(within(group).getAllByTestId('studio-model-option')[0]!);
  await screen.findByTestId('studio-cloud-pictures');
}
const write = (text: string) =>
  fireEvent.change(screen.getByTestId('studio-prompt'), { target: { value: `${text} ${PROMPT_SUFFIX}` } });
const upload = () => {
  const input = screen.getByTestId('studio-frame-first').querySelector('input[type="file"]')!;
  fireEvent.change(input, { target: { files: [new File(['girl'], 'girl.png', { type: 'image/png' })] } });
};

beforeEach(() => {
  sessionStorage.clear();
  URL.createObjectURL = vi.fn(() => 'blob:girl');
  URL.revokeObjectURL = vi.fn();
});

describe('pictures of the composer', () => {
  it('shows the chosen file at once and asks the price only after the server has checked it (ru)', async () => {
    const server = { status: 'VALIDATING' };
    const calls = api(server);
    renderStudio(<Composer context={sandbox} />, { segment: 'ru' });
    await chooseHappyWan();
    write('A woman turns.');
    await waitFor(() => expect(generate()).toBeEnabled());

    upload();
    const checking = await screen.findByTestId('studio-picture-checking');
    expect(within(checking).getByRole('img')).toHaveAttribute('src', 'blob:girl');
    expect(checking).toHaveTextContent('Проверяем картинку');
    // Nothing is started without the picture that stands on the screen.
    expect(generate()).toBeDisabled();
    expect(screen.getByTestId('studio-generate-blockers')).toHaveTextContent(
      'Подождите: картинка загружается и проверяется',
    );
    await waitFor(
      () => expect(calls.some(({ route }) => route.startsWith('GET /api/v1/media/'))).toBe(true),
      {
        timeout: 3000,
      },
    );
    expect(estimates(calls).some((body) => body.includes(PICTURE_ID))).toBe(false);

    server.status = 'READY';
    const first = screen.getByTestId('studio-frame-first');
    await waitFor(
      () =>
        expect(within(first).getByRole('img')).toHaveAttribute('src', 'https://media.example.test/girl.webp'),
      { timeout: 3000 },
    );
    expect(screen.queryByTestId('studio-picture-checking')).toBeNull();
    await waitFor(() => expect(estimates(calls).at(-1)).toContain(PICTURE_ID));
    await waitFor(() => expect(generate()).toBeEnabled());
    // The browser does not keep the file in its memory any longer than it is shown.
    expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:girl');
  });

  it('stops asking and lets go of the file when the form goes away in the middle of the check', async () => {
    const calls = api({ status: 'VALIDATING' });
    const asked = () => calls.filter(({ route }) => route.startsWith('GET /api/v1/media/')).length;
    const { unmount } = renderStudio(<Composer context={sandbox} />);
    await chooseHappyWan();
    upload();
    await waitFor(() => expect(asked()).toBe(1), { timeout: 3000 });
    unmount();
    await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:girl'));
    // The next question would come after a second.
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(asked()).toBe(1);
  });

  it('says which picture the server refused and goes on without it (ru)', async () => {
    const calls = api({ status: 'REJECTED' });
    renderStudio(<Composer context={sandbox} />, { segment: 'ru' });
    await chooseHappyWan();
    write('A woman turns.');
    upload();
    const first = screen.getByTestId('studio-frame-first');
    expect(await within(first).findByRole('alert', {}, { timeout: 3000 })).toHaveTextContent('girl.png');
    expect(within(first).queryByRole('img')).toBeNull();
    await waitFor(() => expect(generate()).toBeEnabled());
    expect(estimates(calls).some((body) => body.includes(PICTURE_ID))).toBe(false);
  });
});

describe('the draft of the sandbox', () => {
  it('comes back after a reload with its model, words and pictures, and asks for a new link of the picture', async () => {
    api({ status: 'READY' });
    const draft = sessionDraft('person-1', PROJECT_ID);
    const first = renderStudio(<Composer context={sandbox} draft={draft} />);
    await chooseHappyWan();
    write('A woman turns to the window.');
    upload();
    await waitFor(() => expect(sessionStorage.getItem(sessionStorage.key(0)!)).toContain(PICTURE_ID), {
      timeout: 3000,
    });
    const stored = Object.values({ ...sessionStorage }).join();
    expect(stored).not.toContain('https://');
    expect(stored).not.toMatch(/token/i);
    first.unmount();

    renderStudio(<Composer context={sandbox} draft={sessionDraft('person-1', PROJECT_ID)} />);
    await waitFor(() => expect(screen.getByTestId('studio-model-picker')).toHaveTextContent('HappyWan'));
    expect((screen.getByTestId('studio-prompt') as HTMLTextAreaElement).value).toContain('to the window.');
    expect(await within(screen.getByTestId('studio-frame-first')).findByRole('img')).toHaveAttribute(
      'src',
      'https://media.example.test/girl.webp',
    );
  });

  it('belongs to one person, and a damaged one is an empty form', () => {
    sessionStorage.setItem(
      `video-studio.draft.person-1.${PROJECT_ID}`,
      '{"values":{"prompt":7,"takes":99,"seconds":-1}}',
    );
    const { values } = sessionDraft('person-1', PROJECT_ID).read()!;
    expect(values).toMatchObject({ prompt: '', takes: 1, seconds: 5, firstFrame: null, pictures: [] });
    expect(sessionDraft('person-2', PROJECT_ID).read()).toBeNull();
    sessionStorage.setItem(`video-studio.draft.person-2.${PROJECT_ID}`, 'not json');
    expect(sessionDraft('person-2', PROJECT_ID).read()).toBeNull();
  });
});
