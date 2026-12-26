import { DeleteObjectsCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

/** Where rendered files are kept: R2 in real runs, an in-memory fake in tests. */
export type ObjectStore = {
    put(name: string, bytes: Buffer): Promise<void>;
    remove(names: string[]): Promise<void>;
};

/** What prune.ts and index.ts need on top of ObjectStore. */
export type ListableStore = ObjectStore & { list(): Promise<string[]> };

/** The Content-Type of a rendered file: the pipeline makes only AVIF and JPEG. */
export const contentTypeOf = (name: string): string => (name.endsWith('.avif') ? 'image/avif' : 'image/jpeg');

const VARS = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET'] as const;

/**
 * The R2 bucket named by the R2_* environment variables; throws, naming them, if any is missing. Files are stored as
 * cacheable forever, which is safe because a changed image gets a new name.
 */
export function r2Store(env: NodeJS.ProcessEnv): ListableStore {
    const missing = VARS.filter((v) => !env[v]);

    if (missing.length) {
        throw new Error(`missing environment variables: ${missing.join(', ')} (see .env.example)`);
    }

    const [account, accessKeyId, secretAccessKey, Bucket] = VARS.map((v) => env[v] as string) as [
        string,
        string,
        string,
        string,
    ];

    const client = new S3Client({
        region: 'auto',
        endpoint: `https://${account}.r2.cloudflarestorage.com`,
        credentials: { accessKeyId, secretAccessKey },
    });

    return {
        async put(name, bytes) {
            await client.send(
                new PutObjectCommand({
                    Bucket,
                    Key: name,
                    Body: bytes,
                    ContentType: contentTypeOf(name),
                    CacheControl: 'public, max-age=31536000, immutable',
                }),
            );
        },

        async list() {
            const keys: string[] = [];
            let ContinuationToken: string | undefined;

            do {
                const res = await client.send(new ListObjectsV2Command({ Bucket, ContinuationToken }));

                for (const o of res.Contents ?? []) {
                    if (o.Key) {
                        keys.push(o.Key);
                    }
                }

                ContinuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
            } while (ContinuationToken);
            return keys;
        },

        async remove(names) {
            for (let i = 0; i < names.length; i += 1000) {
                const res = await client.send(
                    new DeleteObjectsCommand({
                        Bucket,
                        Delete: { Objects: names.slice(i, i + 1000).map((Key) => ({ Key })) },
                    }),
                );

                if (res.Errors?.length) {
                    throw new Error(`R2 delete failed: ${res.Errors.map((e) => `${e.Key}: ${e.Message}`).join('; ')}`);
                }
            }
        },
    };
}
