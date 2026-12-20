/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { getAdminForMutation } from "@/hooks/use-user";
import db from "@/lib/db";
import {
  fetchFacebookPost,
  fetchFacebookPageFeed,
  publishFacebookPageNews,
  updateFacebookPageNews,
} from "@/lib/facebook";
import { syncFacebookPostToNews } from "@/lib/facebook-news";
import {
  getFacebookTokenConfiguration,
  saveFacebookPageAccessToken,
} from "@/lib/facebook-settings";
import { recordFacebookSyncStatus } from "@/lib/facebook-sync";
import { NewsEventValidation } from "@/lib/validators";
import { z } from "zod";

export const getAllNewsEvents = async () => {
  try {
    const data = await db.news.findMany({
      orderBy: {
        createdAt: "desc",
      },
    });

    if (!data) {
      return { error: "No news and events found." };
    }

    return { data };
  } catch (error) {
    console.error(error);
    return { error: "Something went wrong." };
  }
};

export const getFacebookSettingsStatus = async () => {
  const { user, error: accessError } = await getAdminForMutation();

  if (!user) {
    return { error: accessError || "Admin permission required." };
  }

  try {
    return { data: await getFacebookTokenConfiguration() };
  } catch (error) {
    console.error("Failed to load Facebook settings status:", error);
    return { error: "Failed to load Facebook settings." };
  }
};

export const updateFacebookPageAccessToken = async (token: string) => {
  const { user, error: accessError } = await getAdminForMutation();

  if (!user) {
    return { error: accessError || "Admin permission required." };
  }

  const normalizedToken = token.trim();
  if (!normalizedToken) {
    return { error: "A Facebook Page access token is required." };
  }

  if (normalizedToken.length < 20) {
    return { error: "That Facebook access token appears to be incomplete." };
  }

  try {
    const settings = await saveFacebookPageAccessToken(normalizedToken);

    await db.logs.create({
      data: {
        action: `${user.name} updated the Facebook Page access token at ${new Date().toLocaleString()}`,
        adminId: user.id,
      },
    });

    return {
      success: "Facebook Page access token saved. Future syncs will use it immediately.",
      data: { updatedAt: settings.updatedAt },
    };
  } catch (error) {
    console.error("Failed to save Facebook Page access token:", error);
    return { error: "Failed to save the Facebook Page access token." };
  }
};

export const createNewsEvent = async (
  values: z.infer<typeof NewsEventValidation>
) => {
  const { user, error: accessError } = await getAdminForMutation();

  if (!user) {
    return { error: accessError || "User not found." };
  }

  const validatedField = NewsEventValidation.safeParse(values);

  if (!validatedField.success) {
    const errors = validatedField.error.issues.map((err) => err.message);
    return { error: `Validation Error: ${errors.join(", ")}` };
  }

  const { image, title, content } = validatedField.data;

  try {
    const data = await db.news.create({
      data: {
        image,
        title,
        content,
      },
    });

    await db.logs.create({
      data: {
        action: `${user.name} added ${
          data.title
        } for news/events at ${new Date().toLocaleString()}`,
        adminId: user.id,
      },
    });

    return { success: "News/event created successfully", data };
  } catch (error: any) {
    return {
      error: `Failed to create news/event. Please try again. ${
        error.message || ""
      }`,
    };
  }
};

export const updateNewsEvent = async (
  values: z.infer<typeof NewsEventValidation>,
  newsId: string
) => {
  const { user, error: accessError } = await getAdminForMutation();

  if (!user) {
    return { error: accessError || "User not found." };
  }

  if (!newsId) {
    return { error: "News/Event ID is required." };
  }

  const validatedField = NewsEventValidation.safeParse(values);

  if (!validatedField.success) {
    const errors = validatedField.error.issues.map((err) => err.message);
    return { error: `Validation Error: ${errors.join(", ")}` };
  }

  const { image, title, content } = validatedField.data;

  try {
    const data = await db.news.update({
      where: {
        id: newsId,
      },
      data: {
        image,
        content,
        title,
      },
    });

    await db.logs.create({
      data: {
        action: `${user.name} updated ${
          data.title
        } for news/events at ${new Date().toLocaleString()}`,
        adminId: user.id,
      },
    });

    return { success: "News/event updated successfully", data };
  } catch (error: any) {
    return {
      error: `Failed to update news/event. Please try again. ${
        error.message || ""
      }`,
    };
  }
};

export const deleteNewsEvent = async (newsId: string) => {
  const { user, error: accessError } = await getAdminForMutation();

  if (!user) {
    return { error: accessError || "User not found." };
  }

  if (!newsId) {
    return { error: "News/Event ID is required." };
  }

  try {
    const data = await db.news.delete({
      where: {
        id: newsId,
      },
    });

    await db.logs.create({
      data: {
        action: `${user.name} deleted ${
          data.title
        } at ${new Date().toLocaleString()}`,
        adminId: user.id,
      },
    });

    return { success: "News/event deleted successfully", data };
  } catch (error: any) {
    return {
      error: `Failed to delete news/event. Please try again. ${
        error.message || ""
      }`,
    };
  }
};

export const publishExistingNewsEventsToFacebook = async () => {
  const { user, error: accessError } = await getAdminForMutation();

  if (!user) {
    return { error: accessError || "User not found." };
  }

  const pageId = process.env.FACEBOOK_PAGE_ID?.trim();

  if (!pageId) {
    return { error: "Missing FACEBOOK_PAGE_ID in .env." };
  }

  try {
    const unpublishedNews = await db.news.findMany({
      where: {
        facebookPostId: null,
      },
      orderBy: {
        createdAt: "asc",
      },
    });

    let publishedCount = 0;
    const errors: string[] = [];

    for (const item of unpublishedNews) {
      try {
        const result = await publishFacebookPageNews(pageId, {
          newsId: item.id,
          title: item.title,
          content: item.content,
          image: item.image,
          link: process.env.NEXT_PUBLIC_APP_URL?.trim()
            ? `${process.env.NEXT_PUBLIC_APP_URL.trim()}/#blogs`
            : undefined,
        });

        await db.news.update({
          where: {
            id: item.id,
          },
          data: {
            facebookPostId: result.postId,
            facebookPermalink: result.permalinkUrl || null,
            facebookPublishedAt: new Date(),
            facebookSyncSource: "APP_BULK_PUBLISH",
            lastFacebookSyncAt: new Date(),
          },
        });

        publishedCount += 1;
      } catch (error) {
        errors.push(
          `${item.title}: ${
            error instanceof Error ? error.message : "Unknown Facebook publish error."
          }`,
        );
      }
    }

    await db.logs.create({
      data: {
        action: `${user.name} bulk published ${publishedCount} news/event post(s) to Facebook at ${new Date().toLocaleString()}`,
        adminId: user.id,
      },
    });

    return {
      success: `Published ${publishedCount} news/event post(s) to Facebook.`,
      data: {
        publishedCount,
        skippedCount: unpublishedNews.length - publishedCount,
        errors,
      },
    };
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? error.message
          : "Failed to publish existing news/events to Facebook.",
    };
  }
};

export const syncFacebookPostsToNews = async () => {
  const { user, error: accessError } = await getAdminForMutation();

  if (!user) {
    return { error: accessError || "User not found." };
  }

  const pageId = process.env.FACEBOOK_PAGE_ID?.trim();

  if (!pageId) {
    return { error: "Missing FACEBOOK_PAGE_ID in .env." };
  }

  try {
    const posts = await fetchFacebookPageFeed(pageId, 25);
    let syncedCount = 0;
    const syncedPostIds = new Set<string>();

    for (const post of posts) {
      if (!post.id) {
        continue;
      }

      await syncFacebookPostToNews(post, "FACEBOOK_IMPORT");
      syncedCount += 1;
      syncedPostIds.add(post.id);
    }

    // Reels are not consistently returned by Facebook's Page feed. Revisit
    // already-imported Reel records that have only a thumbnail so a manual
    // sync can download and attach their playable video source.
    const imageOnlyReels = await db.news.findMany({
      where: {
        facebookPostId: { not: null },
        videoUrl: null,
        facebookPermalink: { contains: "/reel/" },
      },
      select: { facebookPostId: true },
      orderBy: { updatedAt: "desc" },
      take: 25,
    });

    for (const item of imageOnlyReels) {
      if (!item.facebookPostId || syncedPostIds.has(item.facebookPostId)) {
        continue;
      }

      try {
        const post = await fetchFacebookPost(pageId, item.facebookPostId);
        if (!post?.id) {
          continue;
        }

        await syncFacebookPostToNews(post, "FACEBOOK_IMPORT");
        syncedCount += 1;
      } catch (error) {
        console.error(
          `Failed to repair Facebook Reel ${item.facebookPostId}:`,
          error,
        );
      }
    }

    await db.logs.create({
      data: {
        action: `${user.name} imported ${syncedCount} Facebook page post(s) into news/events at ${new Date().toLocaleString()}`,
        adminId: user.id,
      },
    });

    await recordFacebookSyncStatus({
      ok: true,
      mode: "facebook-to-system",
      source: "admin:manual-facebook-sync",
      publishedToFacebookCount: 0,
      importedFromFacebookCount: syncedCount,
      publishErrors: [],
      importErrors: [],
      ranAt: new Date().toISOString(),
      message: "Facebook sync completed successfully.",
    });

    return {
      success: `Imported ${syncedCount} Facebook post(s) into news/events.`,
      data: {
        syncedCount,
      },
    };
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Failed to sync Facebook posts into news/events.";

    await recordFacebookSyncStatus({
      ok: false,
      mode: "facebook-to-system",
      source: "admin:manual-facebook-sync",
      publishedToFacebookCount: 0,
      importedFromFacebookCount: 0,
      publishErrors: [],
      importErrors: [message],
      ranAt: new Date().toISOString(),
      message: "Facebook sync completed with errors.",
    });

    return {
      error: message,
    };
  }
};

export const syncNewsEventUpdateToFacebook = async (
  newsId: string,
  values: z.infer<typeof NewsEventValidation>,
) => {
  const { user, error: accessError } = await getAdminForMutation();

  if (!user) {
    return { error: accessError || "User not found." };
  }

  const pageId = process.env.FACEBOOK_PAGE_ID?.trim();

  if (!pageId) {
    return { error: "Missing FACEBOOK_PAGE_ID in .env." };
  }

  try {
    const news = await db.news.findUnique({
      where: {
        id: newsId,
      },
      select: {
        id: true,
        facebookPostId: true,
      },
    });

    if (!news?.facebookPostId) {
      return { error: "This news/event does not have a Facebook post yet." };
    }

    const result = await updateFacebookPageNews(pageId, news.facebookPostId, {
      title: values.title,
      content: values.content,
      link: process.env.NEXT_PUBLIC_APP_URL?.trim()
        ? `${process.env.NEXT_PUBLIC_APP_URL.trim()}/#blogs`
        : undefined,
    });

    await db.news.update({
      where: {
        id: newsId,
      },
      data: {
        facebookPermalink: result.permalinkUrl || null,
        facebookSyncSource: "APP_UPDATE",
        lastFacebookSyncAt: new Date(),
      },
    });

    return { success: "Facebook post updated successfully." };
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? error.message
          : "Failed to sync news/event update to Facebook.",
    };
  }
};
