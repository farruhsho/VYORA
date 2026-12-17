import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { HomeRailsService } from './home-rails.service';
import { TaxonomyService } from './taxonomy.service';

const api = routes.admin;

@Controller()
export class TaxonomyController {
  constructor(
    private readonly taxonomy: TaxonomyService,
    private readonly rails: HomeRailsService,
  ) {}

  @Route(api.listGenres)
  listGenres() {
    return this.taxonomy.genres();
  }

  @Route(api.createGenre)
  createGenre(@Input() { body }: RouteInput<typeof api.createGenre>) {
    return this.taxonomy.createGenre(body);
  }

  @Route(api.updateGenre)
  updateGenre(@Input() { params, body }: RouteInput<typeof api.updateGenre>) {
    return this.taxonomy.updateGenre(params.genreId, body);
  }

  @Route(api.deleteGenre)
  deleteGenre(@Input() { params }: RouteInput<typeof api.deleteGenre>) {
    return this.taxonomy.deleteGenre(params.genreId);
  }

  @Route(api.reorderGenres)
  reorderGenres(@Input() { body }: RouteInput<typeof api.reorderGenres>) {
    return this.taxonomy.reorderGenres(body.ids);
  }

  @Route(api.listCollections)
  listCollections(@Input() { query }: RouteInput<typeof api.listCollections>) {
    return this.taxonomy.collections(query);
  }

  @Route(api.createCollection)
  createCollection(@Input() { body }: RouteInput<typeof api.createCollection>) {
    return this.taxonomy.createCollection(body);
  }

  @Route(api.getCollection)
  getCollection(@Input() { params }: RouteInput<typeof api.getCollection>) {
    return this.taxonomy.collection(params.collectionId);
  }

  @Route(api.updateCollection)
  updateCollection(@Input() { params, body }: RouteInput<typeof api.updateCollection>) {
    return this.taxonomy.updateCollection(params.collectionId, body);
  }

  @Route(api.setCollectionSeries)
  setCollectionSeries(@Input() { params, body }: RouteInput<typeof api.setCollectionSeries>) {
    return this.taxonomy.setCollectionSeries(params.collectionId, body.seriesIds);
  }

  @Route(api.deleteCollection)
  deleteCollection(@Input() { params }: RouteInput<typeof api.deleteCollection>) {
    return this.taxonomy.deleteCollection(params.collectionId);
  }

  @Route(api.getHomeRails)
  getHomeRails() {
    return this.rails.read();
  }

  @Route(api.setHomeRails)
  setHomeRails(@Input() { body }: RouteInput<typeof api.setHomeRails>) {
    return this.rails.set(body);
  }
}
