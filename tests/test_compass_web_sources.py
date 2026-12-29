import httpx
import pytest


@pytest.mark.asyncio
async def test_source_reader_extracts_text_and_never_sends_to_private_redirect():
    from careerpilot.compass_web_sources import PublicPageReader
    calls = []
    def handler(request):
        calls.append(str(request.url))
        if request.url.path == '/redirect':
            return httpx.Response(302, headers={'location': 'http://127.0.0.1/private'})
        return httpx.Response(200, headers={'content-type': 'text/html; charset=utf-8'},
            text='<html><script>secret-script</script><h1>岗位职责</h1><p>负责需求分析与产品迭代。</p></html>')
    async def resolve(host):
        return ['93.184.216.34']
    reader = PublicPageReader(transport=httpx.MockTransport(handler), resolver=resolve)
    assert await reader.read('http://127.0.0.1/private') is None
    text = await reader.read('https://example.org/job')
    assert '需求分析' in text and 'secret-script' not in text
    assert await reader.read('https://example.org/redirect') is None
    assert calls == ['https://93.184.216.34/job', 'https://93.184.216.34/redirect']


@pytest.mark.asyncio
async def test_source_reader_rejects_oversize_nontext_and_private_dns():
    from careerpilot.compass_web_sources import PublicPageReader
    async def resolve(host):
        return ['10.0.0.1']
    reader = PublicPageReader(resolver=resolve)
    assert await reader.read('https://internal.example.org/') is None
    assert await reader.read('file:///etc/passwd') is None
    assert await reader.read('https://user:password@example.org/') is None
