// @vitest-environment-options { "url": "http://192.168.1.5:3000/ru" }
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { person, renderAs } from '@/features/account/testing';
import { isUnencryptedAddress } from '@/lib/utils/address';
import { UnencryptedAddressWarning } from './SellerParts';

describe('a page that is opened over the home network', () => {
  it('sends the owner to the computer that runs the site (ru)', () => {
    renderAs(person({ roles: ['owner'] }), <UnencryptedAddressWarning />, 'ru');
    const warning = screen.getByTestId('app-unencrypted-address');
    expect(warning).toHaveTextContent('Не вводите ключ на этой странице');
    expect(warning).toHaveTextContent('http://192.168.1.5:3000');
    expect(warning).toHaveTextContent('http://localhost:3000/admin');
  });

  it.each([
    ['http:', '192.168.1.5', true],
    ['http:', 'dastovia.local', true],
    ['http:', 'localhost', false],
    ['http:', 'studio.localhost', false],
    ['http:', '127.0.0.1', false],
    ['http:', '[::1]', false],
    ['https:', '192.168.1.5', false],
    ['https:', 'example.com', false],
  ])('%s//%s unencrypted: %s', (protocol, hostname, unencrypted) => {
    expect(isUnencryptedAddress({ protocol, hostname })).toBe(unencrypted);
  });
});
