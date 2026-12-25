// the load of a game on the GPU (latency_bench gpu=, backend_test GPU_MS)
#pragma once
// the game on the GPU: a device of its own, a heavy pixel shader; at most 2 frames queued
struct gpu_load
{
	ComPtr<ID3D11Device> dev; ComPtr<ID3D11DeviceContext> ctx; ComPtr<ID3D11VertexShader> vs; ComPtr<ID3D11PixelShader> ps;
	ComPtr<ID3D11RenderTargetView> rt; ComPtr<ID3D11Buffer> cb; ComPtr<ID3D11Query> q[2]; int at = 0, loops = 0; bool used[2] = {};
	void draw(int n)
	{
		const int c[4] = {n, 0, 0, 0};
		ctx->UpdateSubresource(cb.Get(), 0, nullptr, c, 0, 0);
		D3D11_VIEWPORT v = {0, 0, 1920, 1080, 0, 1};
		ctx->RSSetViewports(1, &v); ctx->OMSetRenderTargets(1, rt.GetAddressOf(), nullptr);
		ctx->IASetPrimitiveTopology(D3D11_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
		ctx->VSSetShader(vs.Get(), 0, 0); ctx->PSSetShader(ps.Get(), 0, 0); ctx->PSSetConstantBuffers(0, 1, cb.GetAddressOf());
		ctx->Draw(3, 0);
	}
	void wait(ID3D11Query* x) { BOOL d; while (ctx->GetData(x, &d, sizeof(d), 0) == S_FALSE) YieldProcessor(); }
	bool init(double ms)
	{
		if (FAILED(D3D11CreateDevice(0, D3D_DRIVER_TYPE_HARDWARE, 0, 0, 0, 0, D3D11_SDK_VERSION, &dev, 0, &ctx))) return false;
		const char* s = "cbuffer c{int n;};float4 v(uint i:SV_VertexID):SV_Position{return float4(i==2?3:-1,i==1?3:-1,0,1);}"
			"float4 p(float4 a:SV_Position):SV_Target{float x=a.x*.001;[loop]for(int i=0;i<n;i++)x=sin(x*1.7+a.y*.01)+cos(x);return x;}";
		ComPtr<ID3DBlob> a, b, e;
		if (FAILED(D3DCompile(s, strlen(s), 0, 0, 0, "v", "vs_5_0", 0, 0, &a, &e)) || FAILED(D3DCompile(s, strlen(s), 0, 0, 0, "p", "ps_5_0", 0, 0, &b, &e))) return false;
		dev->CreateVertexShader(a->GetBufferPointer(), a->GetBufferSize(), 0, &vs); dev->CreatePixelShader(b->GetBufferPointer(), b->GetBufferSize(), 0, &ps);
		D3D11_TEXTURE2D_DESC d = {1920, 1080, 1, 1, DXGI_FORMAT_R8G8B8A8_UNORM, {1, 0}, D3D11_USAGE_DEFAULT, D3D11_BIND_RENDER_TARGET, 0, 0};
		ComPtr<ID3D11Texture2D> t; dev->CreateTexture2D(&d, 0, &t); dev->CreateRenderTargetView(t.Get(), 0, &rt);
		D3D11_BUFFER_DESC bd = {16, D3D11_USAGE_DEFAULT, D3D11_BIND_CONSTANT_BUFFER, 0, 0, 0}; dev->CreateBuffer(&bd, 0, &cb);
		D3D11_QUERY_DESC qd = {D3D11_QUERY_EVENT, 0}; for (auto& x : q) dev->CreateQuery(&qd, &x);
		auto time = [&](int n) { double best = 1e9; for (int i = 0; i < 6; ++i) { const double t0 = now(); draw(n); ctx->End(q[0].Get()); wait(q[0].Get()); best = std::min(best, now() - t0); } return best; };
		loops = 40; double t1 = time(loops);
		while (t1 < 3 && loops < 20000) { loops *= 2; t1 = time(loops); }
		loops = std::max(1, int(loops * ms / t1));
		const double got = time(loops);
		printf("gpu load: %.1f ms a frame\n", got);
		return got > ms * .6 && got < ms * 1.6; // else the numbers would be of an idle GPU
	}
	void frame() { if (!loops) return; if (used[at]) wait(q[at].Get()); draw(loops); ctx->End(q[at].Get()); ctx->Flush(); used[at] = true; at ^= 1; }
};
