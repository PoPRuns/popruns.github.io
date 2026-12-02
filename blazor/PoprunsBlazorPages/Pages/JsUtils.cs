using Microsoft.JSInterop;

namespace PoprunsBlazorPages.Pages;

public static class JsUtils
{
    public static async Task UpdateNavbarIfChanged(this IJSRuntime js, string expectedOuterNavbarId)
        => await js.InvokeVoidAsync_("updateNavbarIfChanged", expectedOuterNavbarId);

    public static async Task SetBackgroundImage(this IJSRuntime js, string path) => await js.InvokeVoidAsync_("setBackgroundImage", path);

    public static async Task SetFavicon(this IJSRuntime js, string href) => await js.InvokeVoidAsync_("setFavicon", href);

    private static async Task InvokeVoidAsync_(this IJSRuntime js, string identifier, params object?[]? args)
    {
        try
        {
            await js.InvokeVoidAsync(identifier, args);
        }
        catch (Exception e)
        {
            Console.WriteLine($"Failed to invoke JS function \"{identifier}\"");
            Console.WriteLine(e.Message);
        }
    }
}
