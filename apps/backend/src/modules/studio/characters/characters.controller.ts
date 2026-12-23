import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { UserActor } from '../../../kernel/context/actor';
import { CurrentUser } from '../../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../../kernel/http/route.decorator';
import { CharacterReferencesService } from './character-references.service';
import { CharactersService } from './characters.service';

const api = routes.characters;

/** The people of a series («Актёры»): the character library of a project and the pictures of each character. */
@Controller()
export class CharactersController {
  constructor(
    private readonly characters: CharactersService,
    private readonly references: CharacterReferencesService,
  ) {}

  @Route(api.listCharacters)
  listCharacters(
    @Input() { params, query }: RouteInput<typeof api.listCharacters>,
    @CurrentUser() user: UserActor,
  ) {
    return this.characters.list(user, params.projectId, query);
  }

  @Route(api.createCharacter)
  createCharacter(
    @Input() { params, body }: RouteInput<typeof api.createCharacter>,
    @CurrentUser() user: UserActor,
  ) {
    return this.characters.create(user, params.projectId, body);
  }

  @Route(api.getCharacter)
  getCharacter(@Input() { params }: RouteInput<typeof api.getCharacter>, @CurrentUser() user: UserActor) {
    return this.characters.get(user, params.characterId);
  }

  @Route(api.updateCharacter)
  updateCharacter(
    @Input() { params, body }: RouteInput<typeof api.updateCharacter>,
    @CurrentUser() user: UserActor,
  ) {
    return this.characters.update(user, params.characterId, body);
  }

  @Route(api.deleteCharacter)
  deleteCharacter(
    @Input() { params }: RouteInput<typeof api.deleteCharacter>,
    @CurrentUser() user: UserActor,
  ) {
    return this.characters.delete(user, params.characterId);
  }

  @Route(api.listReferences)
  listReferences(
    @Input() { params, query }: RouteInput<typeof api.listReferences>,
    @CurrentUser() user: UserActor,
  ) {
    return this.references.list(user, params.characterId, query);
  }

  @Route(api.addReference)
  addReference(
    @Input() { params, body }: RouteInput<typeof api.addReference>,
    @CurrentUser() user: UserActor,
  ) {
    return this.references.add(user, params.characterId, body);
  }

  @Route(api.updateReference)
  updateReference(
    @Input() { params, body }: RouteInput<typeof api.updateReference>,
    @CurrentUser() user: UserActor,
  ) {
    return this.references.update(user, params.referenceId, body);
  }

  @Route(api.deleteReference)
  deleteReference(
    @Input() { params }: RouteInput<typeof api.deleteReference>,
    @CurrentUser() user: UserActor,
  ) {
    return this.references.delete(user, params.referenceId);
  }
}
