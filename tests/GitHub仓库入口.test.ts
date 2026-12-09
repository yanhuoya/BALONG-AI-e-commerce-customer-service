import { describe, expect, it, vi } from 'vitest'
import { officialTutorialLink } from '@/app/sidebarFooter'
import { buildAppRefreshChecker } from '../electron/appRefresh'

const repositoryPath = 'yanhuoya/BALONG-AI-e-commerce-customer-service'
const repositoryUrl = `https://github.com/${repositoryPath}`
const installer = 'BalongAI-Setup-1.0.400-win-x64.exe'

describe('客户端 GitHub 仓库入口', () => {
  it('教程和正式版检查使用新仓库', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        tag_name: 'v1.0.400',
        draft: false,
        prerelease: false,
        assets: [{ name: installer }],
      }),
    )
    const result = await buildAppRefreshChecker('1.0.353', request)(true)

    expect(officialTutorialLink).toBe(`${repositoryUrl}#快速使用`)
    expect(request).toHaveBeenCalledWith(
      `https://api.github.com/repos/${repositoryPath}/releases/latest`,
      expect.objectContaining({ credentials: 'omit', redirect: 'error' }),
    )
    expect(result).toMatchObject({
      status: 'available',
      releaseUrl: `${repositoryUrl}/releases/tag/v1.0.400`,
    })
  })

  it('限流时只接受新仓库的安装包条目', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 429 }))
    const pageRequest = vi
      .fn()
      .mockResolvedValueOnce({
        status: 302,
        location: `${repositoryUrl}/releases/tag/v1.0.400`,
        contentType: null,
        body: '',
      })
      .mockResolvedValueOnce({
        status: 200,
        location: null,
        contentType: 'text/html; charset=utf-8',
        body: `<a href="/${repositoryPath}/releases/download/v1.0.400/${installer}">${installer}</a>`,
      })
    const check = buildAppRefreshChecker('1.0.353', request, pageRequest)

    await expect(check(true)).resolves.toMatchObject({ status: 'available' })
    expect(pageRequest).toHaveBeenNthCalledWith(
      2,
      `${repositoryUrl}/releases/expanded_assets/v1.0.400`,
      expect.any(AbortSignal),
    )

    pageRequest.mockClear().mockResolvedValueOnce({
      status: 302,
      location:
        'https://github.com/other-owner/BALONG-AI-e-commerce-customer-service/releases/tag/v1.0.400',
      contentType: null,
      body: '',
    })
    await expect(check(true)).rejects.toThrow('更新信息异常')
    expect(pageRequest).toHaveBeenCalledTimes(1)
  })

  it('仓库没有匿名可读的 Release 时返回暂无正式版本', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 404 }))
    const pageRequest = vi.fn()
    await expect(buildAppRefreshChecker('1.0.353', request, pageRequest)(false)).resolves.toEqual({
      currentVersion: '1.0.353',
      latestVersion: null,
      status: 'unpublished',
      releaseUrl: null,
    })
    expect(pageRequest).not.toHaveBeenCalled()
  })
})
