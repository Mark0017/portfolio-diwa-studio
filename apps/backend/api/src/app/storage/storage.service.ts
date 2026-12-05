import { Global, Injectable, Logger, Module, OnApplicationBootstrap } from '@nestjs/common';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AppConfigService } from '../config/app-config.service';

/**
 * Supabase Storage access with the service-role key (server only).
 * - Knowledge files go to a PRIVATE bucket (no storage policies → only the backend can read them).
 * - Agent avatars go to a PUBLIC bucket so widgets can display them.
 */
@Injectable()
export class StorageService implements OnApplicationBootstrap {
  private readonly logger = new Logger(StorageService.name);
  private client?: SupabaseClient;

  constructor(private readonly config: AppConfigService) {}

  get isConfigured(): boolean {
    return !!(this.config.supabaseUrl && this.config.supabaseServiceRoleKey);
  }

  private supabase(): SupabaseClient {
    if (!this.client) {
      const { url, key } = this.config.requireSupabaseAdmin();
      this.client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    }
    return this.client;
  }

  async onApplicationBootstrap(): Promise<void> {
    if (!this.isConfigured) return;
    await this.ensureBucket(this.config.knowledgeBucket, false, this.config.knowledgeMaxFileBytes);
    await this.ensureBucket(this.config.avatarBucket, true, 2 * 1024 * 1024, ['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
  }

  private async ensureBucket(name: string, isPublic: boolean, fileSizeLimit: number, allowedMimeTypes?: string[]) {
    try {
      const { data } = await this.supabase().storage.getBucket(name);
      if (data) return;
      const { error } = await this.supabase().storage.createBucket(name, {
        public: isPublic,
        fileSizeLimit,
        allowedMimeTypes,
      });
      if (error) throw error;
      this.logger.log(`Created storage bucket "${name}" (${isPublic ? 'public' : 'private'}).`);
    } catch (error) {
      this.logger.warn(`Could not verify storage bucket "${name}": ${(error as Error).message}`);
    }
  }

  async upload(bucket: string, path: string, body: Buffer, contentType: string): Promise<void> {
    const { error } = await this.supabase().storage.from(bucket).upload(path, body, { contentType, upsert: true });
    if (error) throw new Error(`Storage upload failed: ${error.message}`);
  }

  async download(bucket: string, path: string): Promise<Buffer> {
    const { data, error } = await this.supabase().storage.from(bucket).download(path);
    if (error || !data) throw new Error(`Storage download failed: ${error?.message ?? 'no data'}`);
    return Buffer.from(await data.arrayBuffer());
  }

  async copy(bucket: string, from: string, to: string): Promise<void> {
    const { error } = await this.supabase().storage.from(bucket).copy(from, to);
    if (error) throw new Error(`Storage copy failed: ${error.message}`);
  }

  async remove(bucket: string, paths: string[]): Promise<void> {
    if (!paths.length || !this.isConfigured) return;
    const { error } = await this.supabase().storage.from(bucket).remove(paths);
    if (error) this.logger.warn(`Storage delete failed: ${error.message}`);
  }

  publicUrl(bucket: string, path: string): string {
    return this.supabase().storage.from(bucket).getPublicUrl(path).data.publicUrl;
  }

  /** Extracts the object path when `url` points into our public avatar bucket. */
  avatarPathFromUrl(url: string | null | undefined): string | null {
    if (!url || !this.config.supabaseUrl) return null;
    const prefix = `${this.config.supabaseUrl}/storage/v1/object/public/${this.config.avatarBucket}/`;
    return url.startsWith(prefix) ? decodeURIComponent(url.slice(prefix.length)) : null;
  }
}

@Global()
@Module({ providers: [StorageService], exports: [StorageService] })
export class StorageModule {}
